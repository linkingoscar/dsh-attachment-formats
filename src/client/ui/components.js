// composer 组件：回形针按钮 + 芯片条/状态条 dock + 卡片页图灯箱。
import { useState, useEffect, useRef, jsx, jsxs, Fragment, Tooltip, IconPaperclipOutline16 } from "../runtime.js";
import { ACCEPT } from "../contract.js";
import { useBusState, useChipsState, setBus, removeChip } from "../bus.js";
import { sendChipsNow, intake } from "../intake.js";
import { currentCwd } from "../session-state.js";

// ---- 卡片页图灯箱（Codex 式预览：点卡片看渲染页）-------------------------
function fileUrl(id, name, sessionId) {
	const params = new URLSearchParams({ id, name });
	const cwd = currentCwd(sessionId);
	if (cwd !== undefined) params.set("cwd", cwd);
	if (sessionId !== undefined) params.set("sessionId", sessionId);
	return `/api/attach-formats/file?${params.toString()}`;
}

function PreviewLightbox({ preview, onClose, sessionId }) {
	const [state, setState] = useState({ loading: true, pages: [], idx: 0, error: null });
	useEffect(() => {
		let alive = true;
		const controller = new AbortController();
		(async () => {
			try {
				const r = await fetch(fileUrl(preview.id, "manifest.json", sessionId), { signal: controller.signal });
				const manifest = await r.json();
				const pages = (Array.isArray(manifest?.files) ? manifest.files : [])
					.filter((name) => /^pages\/p\d+\.(png|jpg)$/.test(name))
					.sort();
				if (!alive) return;
				if (pages.length === 0) throw new Error("This document has no page images to preview");
				setState({ loading: false, pages, idx: 0, error: null });
			} catch (error) {
				if (alive) setState({ loading: false, pages: [], idx: 0, error: error instanceof Error ? error.message : String(error) });
			}
		})();
		return () => { alive = false; controller.abort(); };
	}, [preview.id, sessionId]);
	useEffect(() => {
		const onKey = (event) => {
			if (event.key === "Escape") onClose();
			else if (event.key === "ArrowLeft") setState((s) => ({ ...s, idx: Math.max(0, s.idx - 1) }));
			else if (event.key === "ArrowRight") setState((s) => ({ ...s, idx: Math.min(s.pages.length - 1, s.idx + 1) }));
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [onClose]);
	const pageName = state.pages[state.idx];
	return jsxs("div", {
		className: "dshaf-lightbox",
		onClick: onClose,
		role: "dialog",
		"aria-label": `Preview ${preview.id}`,
		children: [
			jsxs("div", {
				className: "dshaf-lightbox-body",
				onClick: (e) => e.stopPropagation(),
				children: [
					jsxs("div", { className: "dshaf-lightbox-head", children: [
						jsx("span", { children: state.loading ? "Loading…" : state.error !== null ? state.error : `Page ${state.idx + 1} / ${state.pages.length}` }),
						jsx("button", { type: "button", className: "dshaf-lightbox-close", "aria-label": "Close preview", onClick: onClose, children: "✕" })
					] }),
					state.loading || state.error !== null
						? null
						: jsx("img", { className: "dshaf-lightbox-img", src: fileUrl(preview.id, pageName, sessionId), alt: `Page ${state.idx + 1}` }),
					state.error === null && state.pages.length > 1
						? jsxs("div", { className: "dshaf-lightbox-nav", children: [
							jsx("button", { type: "button", disabled: state.idx === 0, onClick: () => setState((s) => ({ ...s, idx: s.idx - 1 })), children: "Previous page" }),
							jsx("button", { type: "button", disabled: state.idx >= state.pages.length - 1, onClick: () => setState((s) => ({ ...s, idx: s.idx + 1 })), children: "Next page" })
						] })
						: null
				]
			})
		]
	});
}

// ---- attachment dock：文档卡片条 + 状态条 -------------------------------
function ChipPill({ item, onPreview, sessionId }) {
	const tag = item.kind === "card" ? "Index" : item.kind === "note" ? "Note" : item.kind === "ref" ? "Reference" : "Full text";
	const base = item.chars >= 1000
		? `${(item.chars / 1000).toFixed(1)}k chars · ${tag}`
		: `${item.chars} chars · ${tag}`;
	const meta = item.tagExtra === undefined ? base : `${base} · ${item.tagExtra}`;
	const icon = item.kind === "card" ? "🗂" : item.kind === "ref" ? "📎" : "📄";
	const clickable = item.kind === "card" && item.preview !== null && item.preview !== undefined;
	return jsxs("div", {
		className: clickable ? "dshaf-chip dshaf-chip-clickable" : "dshaf-chip",
		title: clickable ? `${item.name} (${tag}) — click to preview page images` : `${item.name} (${tag})`,
		role: clickable ? "button" : undefined,
		tabIndex: clickable ? 0 : undefined,
		onClick: clickable ? () => onPreview(item.preview) : undefined,
		onKeyDown: clickable ? (e) => { if (e.key === "Enter" || e.key === " ") onPreview(item.preview); } : undefined,
		children: [
			jsx("span", { className: "dshaf-chip-icon", children: icon }),
			jsxs("span", {
				className: "dshaf-chip-text",
				children: [
					jsx("span", { className: "dshaf-chip-name", children: item.name }),
					jsx("span", { className: "dshaf-chip-meta", children: meta })
				]
			}),
			jsx("button", {
				type: "button",
				className: "dshaf-chip-remove",
				"aria-label": `Remove ${item.name}`,
				title: "Remove",
				onClick: (e) => { e.stopPropagation(); removeChip(item.key, sessionId); },
				children: "✕"
			})
		]
	}, item.key);
}
function AttachDock({ sessionId }) {
	const state = useBusState(sessionId);
	const chips = useChipsState(sessionId);
	const [previewItem, setPreviewItem] = useState(null);
	const mine = chips.sessionId === sessionId ? chips.items : [];
	// 有卡片时不显示"已挂载"完成提示（卡片条本身就是状态，避免两条堆叠）
	const showStatus = state !== null && !(mine.length > 0 && state.phase === "done");
	useEffect(() => {
		if (state === null || state.phase !== "done" || mine.length > 0) return;
		const timer = setTimeout(() => setBus(null, sessionId), 3000);
		return () => clearTimeout(timer);
	}, [state?.seq, state?.phase, mine.length, sessionId]);
	if (state === null && mine.length === 0) return null;
	const error = state !== null && state.phase === "error";
	return jsx("div", {
		className: "dshaf-dock",
		children: [
			mine.length > 0
				? jsxs("div", {
					className: "dshaf-chipbar",
					children: [
						jsx("span", { className: "dshaf-chipbar-hint", children: "Attachments" }),
						...mine.map((item) => jsx(ChipPill, { item, onPreview: setPreviewItem, sessionId }, item.key)),
						jsx("button", {
							type: "button",
							className: "dshaf-chip-send",
							title: "Merge the document cards into the message and send",
							onClick: () => sendChipsNow(sessionId),
							children: "Send"
						})
					]
				}, "chips")
				: null,
			showStatus
				? jsx("div", {
					"data-dshaf-phase": state.phase,
					children: jsxs("div", {
						className: `dshaf-bar${error ? " dshaf-bar-error" : ""}`,
						children: [
							jsx("span", {
								className: "dshaf-lead",
								children: state.phase === "working"
									? jsx("span", { className: "dshaf-spinner", "aria-hidden": true })
									: error
										? "⚠"
										: "✓"
							}),
							jsxs("div", {
								className: "dshaf-text",
								children: [
									jsx("div", { className: "dshaf-label", children: state.label }),
									state.detail
										? jsx("div", { className: "dshaf-detail", children: state.detail })
										: null
								]
							}),
							error
								? jsx("button", {
									type: "button",
									className: "dshaf-close",
									"aria-label": "Close notice",
									onClick: () => setBus(null, sessionId),
									children: "✕"
								})
								: null
						]
					})
				}, "status")
				: null,
			previewItem !== null
				? jsx(PreviewLightbox, { preview: previewItem, sessionId, onClose: () => setPreviewItem(null) }, "lightbox")
				: null
		]
	});
}

// ---- attach button ------------------------------------------------------
function AttachButton({ sessionId }) {
	const inputRef = useRef(null);
	return jsxs(Fragment, {
		children: [
			jsx("input", {
				ref: inputRef,
				"data-dshaf-session": sessionId,
				type: "file",
				multiple: true,
				accept: ACCEPT,
				style: { display: "none" },
				"aria-hidden": true,
				tabIndex: -1,
				onChange: (event) => {
					const files = Array.from(event.target.files ?? []);
					event.target.value = "";
					if (files.length > 0) void intake(files, sessionId);
				}
			}),
			jsx(Tooltip, {
				label: "Add attachment (image / PDF / Word / Excel / PPT / text · code)",
				side: "top",
				delayMs: 500,
				children: jsx("button", {
					type: "button",
					className: "dshaf-btn",
					"aria-label": "Add attachment",
					title: sessionId === undefined ? "Add attachment" : undefined,
					onMouseDown: (event) => {
						event.preventDefault();
					},
					onClick: () => {
						inputRef.current?.click();
					},
					children: jsx(IconPaperclipOutline16, { size: 14 })
				})
			})
		]
	});
}


export { ChipPill, AttachDock, AttachButton, PreviewLightbox };
