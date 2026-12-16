// 接收管线：分类 → 本地/主机转换 → 芯片/图片分流 → 按原会话官方注入。
import { DIRECT_TEXT_CHARS, MAX_CACHE_BYTES, MAX_TEXT_BYTES, b64ToBytes, classifyFile } from "./contract.js";
import {
  composerTextarea, composerInput, composerReady, currentSessionId, resolveSessionId, currentCwd,
  currentDirectLimit, currentSessionPhase, waitForSessionIdle, nextIntakeSeq, peekIntakeSeq,
  beginIntake, activeSession,
} from "./session-state.js";
import { setBus, addChips, setChips, getBusState, getChipsState } from "./bus.js";
import { attachDraftFiles, attachFilesOfficially, conversationFace, mergeDraftBlocksOfficially, inputShellOf } from "./official-face.js";
import { convertRemote, resolveWorkspaceRef, fileToPngFile, fileToText } from "./browser-convert.js";

// ---- injection into the native pipeline ------------------------------
function injectTexts(notes, sessionId = currentSessionId()) {
	const el = composerTextarea(sessionId);
	if (el === null) return false;
	const blocks = notes
		.map(({ name, text, note, raw }) => (raw
			? `\n\n${text}`
			: note
				? `\n\n[Attachment note: ${name}]\n${text}`
				: `\n\n[Attachment: ${name}]\n${text}`))
		.join("");
	const current = el.value;
	const next = current.trim() === "" ? blocks.replace(/^\n+/, "") : current + blocks;
	const descriptor = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value");
	const setter = descriptor?.set;
	if (typeof setter !== "function") return false; // 描述符缺失：桥接失败，卡片保留
	setter.call(el, next);
	// 合并自检：DOM 值未生效说明桥接失败——绝不静默丢内容
	if (el.value !== next) return false;
	el.setSelectionRange(next.length, next.length);
	el.dispatchEvent(new Event("input", { bubbles: true }));
	try {
		el.focus({ preventScroll: false });
	} catch {
		/* focus is best-effort */
	}
	return true;
}

// ---- send-time merge（发送瞬间把卡片挂进草稿，再走原生提交）----
/** How long to wait for the host to stage the attached files before giving up. */
const UPLOAD_WAIT_TIMEOUT_MS = 120_000;
/**
 * State of the host's staged uploads for the given draft attachment ids.
 * Host >= 0.3 exposes `conversation.fileUploads` and rejects a submit while any attached file is
 * still uploading; older hosts have no such store (and wait for uploads on their own).
 * @returns {{state: "ready"|"pending"|"error", message?: string}|null}
 */
function draftUploadsState(ids) {
	if (ids.length === 0) return null;
	const store = conversationFace()?.fileUploads;
	if (store === undefined || store === null || typeof store.getSnapshot !== "function") return null;
	let snapshot;
	try {
		snapshot = store.getSnapshot();
	} catch {
		return null;
	}
	if (snapshot === null || typeof snapshot !== "object") return null;
	let pending = false;
	let message = null;
	for (const id of ids) {
		const upload = snapshot[id];
		if (upload === undefined) {
			pending = true;
			continue;
		}
		if (upload.status === "error") message = upload.message || upload.reason || "upload failed";
		else if (upload.status !== "ready") pending = true;
	}
	if (message !== null) return { state: "error", message };
	return { state: pending ? "pending" : "ready" };
}
const uploadWaits = new Map();
/** Replay the native Enter submit once every attached file has been staged (host upload gate). */
function waitForUploadsThenSubmit(sessionId, ids) {
	if (uploadWaits.has(sessionId)) return;
	const token = { done: false };
	uploadWaits.set(sessionId, token);
	const started = Date.now();
	const finish = (failure) => {
		if (token.done) return;
		token.done = true;
		uploadWaits.delete(sessionId);
		if (failure !== null) {
			setBus({ phase: "error", label: "File upload failed", detail: failure }, sessionId);
			return;
		}
		// Give the host a beat to re-render its composer gate (uploadsPending → false) before Enter.
		setTimeout(() => {
			if (!submitDraftNatively(sessionId)) {
				setBus({
					phase: "error",
					label: "Could not send the message",
					detail: "The composer is not available; press Enter to send the message again"
				}, sessionId);
			}
		}, 120);
	};
	const tick = () => {
		if (token.done) return;
		const uploads = draftUploadsState(ids);
		if (uploads === null) return finish(null);
		if (uploads.state === "pending") {
			if (Date.now() - started > UPLOAD_WAIT_TIMEOUT_MS) {
				finish("The files did not finish uploading in time; press Send again once they are ready");
				return;
			}
			setTimeout(tick, 120);
			return;
		}
		if (uploads.state === "error") return finish(uploads.message);
		finish(null);
	};
	setTimeout(tick, 0);
}
/** Trigger the native submit (the Enter keymap resolves the busy queue/steer preference). */
function submitDraftNatively(sessionId = currentSessionId()) {
	const el = composerInput(sessionId);
	if (el !== null) {
		try { el.focus({ preventScroll: false }); } catch { /* Focus is best-effort. */ }
		el.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Enter", code: "Enter", keyCode: 13, which: 13,
			bubbles: true, cancelable: true
		}));
		return true;
	}
	const shell = inputShellOf(sessionId);
	if (shell !== undefined && typeof shell.submit === "function") {
		try {
			shell.submit();
			return true;
		} catch {
			/* No mounted editor; the draft remains available for retry. */
		}
	}
	return false;
}
/**
 * Send the composer cards with the current session draft.
 * Document cards carry their original File: it is attached through the native attachment
 * face, so the message shows a compact file chip and the model receives a one-line
 * read-only path handle instead of the extracted text. Notes are informational and
 * never merged; text-only cards (workspace references, older hosts) still merge as text.
 * When the host stages the upload asynchronously (0.3+: sendSession rejects files that are
 * not staged yet) the submit is held and the Enter keymap is replayed once the files are ready.
 * @returns {boolean} true=attached/merged (submit may proceed); false=busy, failed or waiting
 */
function mergeChipsIntoDraft(sessionId = currentSessionId()) {
	const mine = getChipsState(sessionId).items;
	if (mine.length === 0) return true;
	const fileCards = mine.filter((item) => item.file instanceof File);
	const textCards = mine.filter((item) => item.kind !== "note" && !(item.file instanceof File));
	let attachedNative = false;
	let attachedIds = [];
	if (fileCards.length > 0) {
		const attached = attachDraftFiles(fileCards.map((item) => item.file), sessionId);
		if (attached.ok === false) {
			setBus({
				phase: "error",
				label: "Could not attach the files",
				detail: "Press Send once the current reply finishes or the command is canceled; the cards are kept"
			}, sessionId);
			return false;
		}
		if (attached.ok === true) {
			attachedNative = true;
			attachedIds = attached.ids;
			// Those files now live in the composer draft: drop their cards so a retry cannot attach them twice.
			const attachedKeys = new Set(fileCards.map((item) => item.key));
			setChips(mine.filter((item) => !attachedKeys.has(item.key)), sessionId);
		}
	}
	const textItems = attachedNative ? textCards : mine.filter((item) => item.kind !== "note");
	if (textItems.length > 0) {
		const blocks = textItems.map((item) => (
			item.raw ? `\n\n${item.text}`
				: item.note ? `\n\n[Attachment note: ${item.name}]\n${item.text}`
					: `\n\n[Attachment: ${item.name}]\n${item.text}`
		)).join("");
		const official = mergeDraftBlocksOfficially(blocks, sessionId);
		if (official !== null) {
			if (official === false) {
				setBus({
					phase: "error",
					label: "Composer is busy, cards not merged yet",
					detail: "Press Send once the current reply finishes or the command is canceled; card content is kept"
				}, sessionId);
				return false;
			}
		} else {
			// 回退：DOM 桥接（未发布契约；命令认领/忙态一律保留卡片）
			const el = composerTextarea(sessionId);
			if (el === null || el.disabled || el.readOnly) return false;
			const phase = currentSessionPhase(sessionId);
			if (phase === "adjudicating" || phase === "submitting" || phase === "claimed") return false;
			const merged = injectTexts(textItems.map((item) => ({
				name: item.name,
				text: item.text,
				note: item.kind === "note",
				raw: item.kind === "card" || item.kind === "ref"
			})), sessionId);
			if (!merged) {
				setBus({
					phase: "error",
					label: "Card content could not be merged into the composer",
					detail: "Retry with the Send button on the card bar; if it still fails, remove the card and copy the content manually"
				}, sessionId);
				return false;
			}
		}
	}
	setChips([], sessionId);
	if (getBusState(sessionId)?.phase === "done") setBus(null, sessionId);
	if (attachedIds.length > 0) {
		const uploads = draftUploadsState(attachedIds);
		if (uploads !== null && uploads.state === "pending") {
			// Host >= 0.3 rejects a submit while files are still uploading: hold this one (the
			// capture handlers prevent the native submit) and replay Enter once they are staged.
			waitForUploadsThenSubmit(sessionId, attachedIds);
			return false;
		}
		if (uploads !== null && uploads.state === "error") {
			setBus({ phase: "error", label: "File upload failed", detail: uploads.message }, sessionId);
			return false;
		}
	}
	return true;
}
function sendChipsNow(sessionId = currentSessionId()) {
	if (!mergeChipsIntoDraft(sessionId)) return;
	submitDraftNatively(sessionId);
}

async function intake(files, explicitSessionId) {
	if (files.length === 0) return;
	const sessionId = resolveSessionId(explicitSessionId);
	const seq = nextIntakeSeq(sessionId);
	let operation;
	const updateStatus = (patch) => {
		if (!operation?.signal.aborted && seq === peekIntakeSeq(sessionId)) setBus(patch, sessionId);
	};
	if (sessionId === undefined || !composerReady(sessionId)) {
		updateStatus({
			phase: "error",
			label: "Cannot accept attachments",
			detail: "Select/create a workspace first, and wait for the current reply to finish before trying again"
		});
		return;
	}
	try {
		operation = beginIntake(sessionId);
		if (operation.ready !== undefined) await operation.ready;
		const { signal } = operation;
		if (signal.aborted) return;
		const cwd = currentCwd(sessionId);
		const directLimit = currentDirectLimit(sessionId);
		const images = [];
		const nativeFiles = [];
		let attachedCount = 0;
		const chips = [];
		const failedNames = [];
		let firstError = null;
		let budgetTiered = false;
		updateStatus({
			phase: "working",
			label: files.length === 1 ? `Processing ${files[0].name}` : `Processing ${files.length} files`,
			detail: ""
		});
		for (const file of files) {
			if (signal.aborted) return;
			const kind = classifyFile(file);
			try {
				switch (kind) {
					case "native-image": {
						images.push(file);
						break;
					}
					case "browser-image": {
						updateStatus({ phase: "working", label: file.name, detail: "Converting to images…" });
						const png = await fileToPngFile(file);
						if (png !== null) images.push(png);
						else throw new Error("Image decoding failed, not attached");
						break;
					}
					case "text": {
						// 超过主机转存上限：无法零拷贝、也无法上传（零拷贝哈希会读
						// 整个文件，>16MB 时成本过高，直接拒绝）
						if (file.size > MAX_CACHE_BYTES) {
							throw new Error(`File too large (over ${Math.round(MAX_CACHE_BYTES / 1024 / 1024)}MB), not attached`);
						}
						// 工作区零拷贝（P2-1）：较大文本文件先按「名 + 大小 + 完整
						// SHA-256」解析同源路径，命中则挂「引用」卡片，不读内容、
						// 不上传字节，模型用 read 工具读取。
						if (file.size > 512 * 1024) {
							updateStatus({ phase: "working", label: file.name, detail: "Checking for the same file in the workspace…" });
							const ref = await resolveWorkspaceRef(file, cwd, sessionId, signal);
							if (ref !== null) {
								chips.push({
									name: file.name,
									kind: "ref",
									text: `[Attachment reference: ${file.name}]\nWorkspace file: ${ref}\n(Content not uploaded; use the read tool to read it by line, where line numbers are the source coordinates)`,
									tagExtra: "Reference"
								});
								break;
							}
						}
						// ≤2MB：本地解码判断直插还是转存；2–16MB：本地不再解码
						// （避免大文本拖慢浏览器），直接交主机 text-cache 全量落盘。
						if (file.size <= MAX_TEXT_BYTES) {
							updateStatus({ phase: "working", label: file.name, detail: "Reading text…" });
							const text = await fileToText(file);
							if (text.length <= directLimit) {
								chips.push({ name: file.name, kind: "text", text, file });
								break;
							}
							// 超过上下文预算：上传主机落盘 + 索引卡，杜绝顶爆上下文
							if (text.length <= DIRECT_TEXT_CHARS) budgetTiered = true;
							updateStatus({
								phase: "working",
								label: file.name,
								detail: text.length <= DIRECT_TEXT_CHARS ? "Low context, spilling to cache and building an index…" : "Large document, spilling to cache and building an index…"
							});
							const cached = await convertRemote(file, "text-cache", cwd, sessionId, directLimit, { signal });
							if (cached.kind === "index") {
								chips.push({
									name: file.name,
									kind: "card",
									text: cached.card,
									file,
									chars: cached.charCount ?? cached.card.length,
									tagExtra: text.length <= DIRECT_TEXT_CHARS ? "Low context" : undefined
								});
							} else if (cached.kind === "text") {
								chips.push({ name: file.name, kind: "text", text: cached.text, file, chars: cached.charCount ?? cached.text.length });
							} else {
								throw new Error("Failed to spill the long text to cache");
							}
							break;
						}
						// 2MB < size ≤ 16MB：直接交主机（工作区外的大文本也能完整转存）
						updateStatus({ phase: "working", label: file.name, detail: "Large document, uploading, spilling to cache and building an index…" });
						const cached = await convertRemote(file, "text-cache", cwd, sessionId, directLimit, { signal });
						if (cached.kind === "index") {
							chips.push({ name: file.name, kind: "card", text: cached.card, file, chars: cached.charCount ?? cached.card.length });
						} else if (cached.kind === "text") {
							chips.push({ name: file.name, kind: "text", text: cached.text, file, chars: cached.charCount ?? cached.text.length });
						} else {
							throw new Error("Failed to spill the long text to cache");
						}
						break;
					}
					case "pdf":
					case "docx":
					case "xlsx":
					case "pptx":
					case "doc":
					case "xls":
					case "ppt":
					case "epub":
					case "odt":
					case "rtf": {
						updateStatus({
							phase: "working",
							label: file.name,
							detail: kind === "pdf" ? "Extracting the text layer…" : "Extracting text…"
						});
						// PDF 走主机 job 通道：轮询页级进度（渲染/OCR 页号）；其余仅上传进度
						const jobId = kind === "pdf" ? `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : undefined;
						let pollTimer = null;
						if (jobId !== undefined) {
							pollTimer = setInterval(async () => {
								try {
									const r = await fetch(`/api/attach-formats/progress?jobId=${encodeURIComponent(jobId)}`, { signal });
									const p = await r.json();
									if (p?.found === true && p.phase === "working" && p.label) {
										updateStatus({ phase: "working", label: file.name, detail: p.label });
									}
								} catch { /* 轮询失败忽略：主请求自有结果 */ }
							}, 600);
						}
						let result;
						try {
							result = await convertRemote(file, kind, cwd, sessionId, directLimit, {
								jobId, signal,
								onUploadPercent: (pct) => updateStatus({ phase: "working", label: file.name, detail: `Uploading ${pct}%` })
							});
						} finally {
							if (pollTimer !== null) clearInterval(pollTimer);
						}
						if (result.kind === "images") {
							for (const image of result.images) {
								images.push(new File([b64ToBytes(image.data)], image.name, { type: image.mediaType }));
							}
							if (Array.isArray(result.warnings) && result.warnings.length > 0) {
								chips.push({ name: file.name, kind: "note", text: result.warnings.join("\n") });
							}
						} else if (result.kind === "text") {
							const isVision = typeof result.engine === "string" && result.engine.includes("deepseek");
							chips.push({ name: file.name, kind: "text", text: result.text, file, chars: result.charCount ?? result.text.length, tagExtra: [isVision ? "Vision" : null, result.coverage?.status === "missing-text-pages" ? "Needs review" : null].filter(Boolean).join("·") || undefined });
						} else if (result.kind === "index") {
							if (result.tierReason === "budget") budgetTiered = true;
							const isVision = typeof result.engine === "string" && result.engine.includes("deepseek");
							const visionTag = isVision ? "Vision" : undefined;
							const budgetTag = result.tierReason === "budget" ? "Low context" : undefined;
							const tagExtra = [visionTag, budgetTag, result.coverage?.status === "missing-text-pages" ? "Needs review" : null].filter(Boolean).join("·") || undefined;
							chips.push({
								name: file.name,
								kind: "card",
								text: result.card,
								file,
								chars: result.charCount ?? result.card.length,
								tagExtra,
								preview: result.hasPageImages === true && typeof result.id === "string" ? { id: result.id, pageCount: result.pageCount ?? 0 } : null
							});
						}
						break;
					}
					case "tiff": {
						updateStatus({ phase: "working", label: file.name, detail: "Converting to images…" });
						const result = await convertRemote(file, kind, cwd, sessionId, directLimit, {
							signal,
							onUploadPercent: (pct) => updateStatus({ phase: "working", label: file.name, detail: `Uploading ${pct}%` })
						});
						if (result.kind === "images") {
							for (const image of result.images) {
								images.push(new File([b64ToBytes(image.data)], image.name, { type: image.mediaType }));
							}
							if (Array.isArray(result.warnings) && result.warnings.length > 0) {
								chips.push({ name: file.name, kind: "note", text: result.warnings.join("\n") });
							}
						} else if (result.kind === "error") {
							throw new Error(result.error?.message ?? "TIFF conversion failed");
						}
						break;
					}
					default: {
						nativeFiles.push(file);
					}
				}
			} catch (error) {
				failedNames.push(file.name);
				if (firstError === null) firstError = error instanceof Error ? error.message : String(error);
				updateStatus({
					phase: "error",
					label: file.name,
					detail: error instanceof Error ? error.message : String(error)
				});
			}
		}
		if (signal.aborted || seq !== peekIntakeSeq(sessionId)) return;
		const attachments = [...images, ...nativeFiles];
		if (attachments.length > 0) {
			// A retained conversion may outlive its last view. Do not report success
			// for native drafts that would be disposed when our temporary retain ends.
			const attach = () => typeof activeSession.sessionsService?.retain === "function" && composerInput(sessionId) === null
				? null : attachFilesOfficially(attachments, sessionId);
			let attached = attach();
			if (attached === false) {
				updateStatus({ phase: "working", label: "Attachments ready", detail: "Waiting for the original session to be idle before attaching…" });
				await waitForSessionIdle(sessionId, 15_000, signal);
				if (signal.aborted || seq !== peekIntakeSeq(sessionId)) return;
				attached = attach();
			}
			if (attached === true) {
				attachedCount = attachments.length;
			} else {
				failedNames.push(...attachments.map((file) => file.name));
				firstError ??= attached === null
					? "The attachment API of the original session is unavailable, not attached; go back to the original session and retry, or use the native upload button"
					: "The original session did not accept the attachments, try again later";
			}
		}
		if (chips.length > 0) addChips(chips, sessionId);
		const parts = [];
		if (attachedCount > 0) parts.push(`${attachedCount} native attachment(s)`);
		if (chips.length > 0) parts.push(`${chips.length} document card(s)`);
		if (parts.length === 0 && failedNames.length > 0) {
			updateStatus({ phase: "error", label: "Attachment processing failed", detail: firstError ?? "Conversion failed" });
			return;
		}
		updateStatus({
			phase: failedNames.length > 0 ? "error" : "done",
			label: parts.length > 0
				? `Mounted ${parts.join(", ")}${failedNames.length > 0 ? `; ${failedNames.length} file(s) failed` : ""}, the composer stays clean, and everything is merged into the message when you send`
				: "Attachment processing complete",
			detail: firstError ?? (budgetTiered ? "Some documents became index cards because of low context (read them on demand with the read tool, or use /attach full to merge the full text)" : "")
		});
	} catch (error) {
		updateStatus({ phase: "error", label: "Attachment processing failed", detail: error instanceof Error ? error.message : String(error) });
	} finally {
		if (operation?.signal.aborted && seq === peekIntakeSeq(sessionId) && getBusState(sessionId)?.phase === "working") {
			setBus({ phase: "error", label: "Attachment processing canceled", detail: "Go back to the original session and add the files again" }, sessionId);
		}
		operation?.release();
	}
}


export { injectTexts, mergeChipsIntoDraft, sendChipsNow, intake };
