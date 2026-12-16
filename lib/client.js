(function() {

//#region src/client/runtime.js
	let useState;
	let useEffect;
	let useRef;
	let useCallback;
	let useSyncExternalStore;
	let jsx;
	let jsxs;
	let Fragment;
	let Tooltip;
	let IconPaperclipOutline16;
	function initRuntime(require) {
		const react = require("react");
		const jsxRuntime = require("react/jsx-runtime");
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		useState = react.useState;
		useEffect = react.useEffect;
		useRef = react.useRef;
		useCallback = react.useCallback;
		useSyncExternalStore = react.useSyncExternalStore;
		jsx = jsxRuntime.jsx;
		jsxs = jsxRuntime.jsxs;
		Fragment = jsxRuntime.Fragment;
		Tooltip = primitives.Tooltip;
		IconPaperclipOutline16 = primitives.IconPaperclipOutlineRegular ?? primitives.IconPaperclipOutline16;
	}

//#endregion
//#region src/client/contract.js
	const ROUTE_PATH = "/api/attach-formats/convert";
	const MAX_TEXT_BYTES = 2097152;
	const MAX_TEXT_CHARS = 3e5;
	/** 文本直插草稿的阈值；超过则上传主机走索引卡模式（T2）。 */
	const DIRECT_TEXT_CHARS = 8e4;
	/** 长文本上传主机的字节上限。 */
	const MAX_CACHE_BYTES = 16777216;
	const RASTER_PIXEL_CAP = 8e6;
	const NATIVE_IMAGE_TYPES = /* @__PURE__ */ new Set([
		"image/png",
		"image/jpeg",
		"image/webp",
		"image/gif"
	]);
	const TEXT_EXTENSIONS = /* @__PURE__ */ new Set([
		"txt",
		"md",
		"markdown",
		"csv",
		"tsv",
		"json",
		"jsonl",
		"ndjson",
		"yaml",
		"yml",
		"toml",
		"ini",
		"cfg",
		"conf",
		"env",
		"log",
		"xml",
		"html",
		"htm",
		"css",
		"scss",
		"less",
		"js",
		"mjs",
		"cjs",
		"jsx",
		"ts",
		"tsx",
		"py",
		"java",
		"kt",
		"kts",
		"c",
		"h",
		"cpp",
		"hpp",
		"cc",
		"cs",
		"go",
		"rs",
		"rb",
		"php",
		"swift",
		"scala",
		"sql",
		"r",
		"lua",
		"pl",
		"dart",
		"ex",
		"exs",
		"elm",
		"hs",
		"clj",
		"fs",
		"fsx",
		"vue",
		"svelte",
		"graphql",
		"gql",
		"proto",
		"sh",
		"bat",
		"cmd",
		"ps1",
		"dockerfile",
		"makefile",
		"cmake",
		"gradle",
		"properties",
		"gitignore",
		"gitattributes",
		"editorconfig",
		"tex",
		"rst"
	]);
	const ACCEPT = [
		"image/png",
		"image/jpeg",
		"image/webp",
		"image/gif",
		"image/bmp",
		"image/avif",
		"image/svg+xml",
		"image/x-icon",
		"image/tiff",
		"application/pdf",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		"application/vnd.openxmlformats-officedocument.presentationml.presentation",
		"application/msword",
		"application/vnd.ms-excel",
		"application/vnd.ms-powerpoint",
		"application/epub+zip",
		"application/vnd.oasis.opendocument.text",
		"application/rtf",
		"text/plain",
		"text/markdown",
		"text/csv",
		"application/json",
		"application/xml",
		".js",
		".ts",
		".jsx",
		".tsx",
		".py",
		".java",
		".go",
		".rs",
		".c",
		".h",
		".cpp",
		".cs",
		".rb",
		".php",
		".sh",
		".bat",
		".ps1",
		".sql",
		".yaml",
		".yml",
		".toml",
		".ini",
		".log",
		".vue",
		".svelte",
		".css",
		".scss",
		".html",
		".graphql",
		".doc",
		".xls",
		".ppt",
		".tiff",
		".tif",
		".epub",
		".odt",
		".rtf"
	].join(",");
	function extensionOf(name) {
		const base = String(name ?? "").toLowerCase();
		const dot = base.lastIndexOf(".");
		if (dot < 0 || dot === base.length - 1) return "";
		return base.slice(dot + 1);
	}
	function baseNameOf(name) {
		const base = String(name ?? "").replace(/\\/g, "/").split("/").pop() ?? "attachment";
		const dot = base.lastIndexOf(".");
		return dot > 0 ? base.slice(0, dot) : base;
	}
	function b64ToBytes(data) {
		const binary = atob(String(data ?? ""));
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
		return bytes;
	}
	function classifyFile(file) {
		const type = (file.type || "").toLowerCase();
		const ext = extensionOf(file.name);
		if (NATIVE_IMAGE_TYPES.has(type)) return "native-image";
		if (type === "application/pdf" || ext === "pdf") return "pdf";
		if (ext === "docx" || ext === "xlsx" || ext === "pptx") return ext;
		if (ext === "doc" || ext === "xls" || ext === "ppt") return ext;
		if (ext === "epub" || ext === "odt" || ext === "rtf") return ext;
		if (ext === "tiff" || ext === "tif" || type === "image/tiff") return "tiff";
		if (ext === "svg" || type === "image/svg+xml") return "browser-image";
		if (type.startsWith("image/")) return "browser-image";
		if (TEXT_EXTENSIONS.has(ext) || type.startsWith("text/") || type === "application/json" || type.endsWith("+json") || type === "application/xml" || type === "application/x-yaml" || type === "application/javascript") return "text";
		return "unsupported";
	}

//#endregion
//#region src/client/session-state.js
	function composerRoot(sessionId) {
		const markers = document.querySelectorAll?.("[data-dshaf-session]") ?? [];
		for (const marker of markers) if (marker.getAttribute("data-dshaf-session") === sessionId) return marker.closest("[data-composer-card]");
		return typeof activeSession.sessionsService?.retain !== "function" && sessionId === currentSessionId() ? document : null;
	}
	function composerTextarea(sessionId = currentSessionId()) {
		const el = composerRoot(sessionId)?.querySelector("[data-composer-card] textarea, textarea");
		return el instanceof HTMLTextAreaElement ? el : null;
	}
	/**
	* v0.1.1 使用 textarea；v0.1.2-alpha.1 起编辑器改为 Lexical contenteditable。
	* 这里只做定位/可用性判断，草稿写入仍优先走官方 conversation.input surface。
	*/
	/** @returns {HTMLTextAreaElement|HTMLElement|null} */
	function composerInput(sessionId = currentSessionId()) {
		return composerTextarea(sessionId) ?? composerRoot(sessionId)?.querySelector("[data-composer-input]") ?? null;
	}
	function composerReady(sessionId = currentSessionId()) {
		const el = composerInput(sessionId);
		if (el === null) return false;
		if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
		return el.getAttribute?.("aria-disabled") !== "true" && (el.isContentEditable === true || el.getAttribute?.("contenteditable") === "true");
	}
	function isComposerInputTarget(target) {
		if (target === null || target === void 0) return false;
		const input = composerInput(eventSessionId(target));
		if (input === null) return false;
		if (target === input) return true;
		return typeof target.closest === "function" && target.closest("[data-composer-input]") === input;
	}
	/** Target the enclosing conversation; page-level intake defaults to the main view. */
	function eventSessionId(target) {
		const region = target?.closest?.("[data-composer-card], [data-conversation-content]");
		if (region) {
			const id = region.querySelector?.("[data-dshaf-session]")?.getAttribute("data-dshaf-session");
			if (typeof id === "string" && id !== "") return id;
			if (typeof activeSession.sessionsService?.retain === "function") return void 0;
		}
		return currentSessionId();
	}
	/** @type {any} */
	let activeCtx = null;
	function setActiveCtx(ctx) {
		activeCtx = ctx;
	}
	function currentSessionId() {
		return shellCurrentSessionId();
	}
	/**
	* 会话状态单例：sessionsService 由 apply 注入（客户端 runtime 的 ISessions，
	* 形状远超本插件所需，any 边界声明）。会话 ID 由插槽或 mainView 引用确定。
	* @type {{ sessionsService: any }}
	*/
	let activeSession = { sessionsService: void 0 };
	function shellCurrentSessionId() {
		const { sessionsService } = activeSession;
		if (sessionsService === void 0) return void 0;
		try {
			const snapshot = sessionsService.list.getSnapshot();
			return Object.values(snapshot?.byId ?? {}).find((row) => (row.retainedBy?.mainView ?? 0) > 0)?.id ?? (typeof snapshot?.current === "string" && snapshot.current !== "" ? snapshot.current : void 0);
		} catch {
			return;
		}
	}
	function resolveSessionId(explicit) {
		if (explicit !== void 0) return typeof explicit === "string" && explicit !== "" ? explicit : void 0;
		return currentSessionId();
	}
	function currentCwd(sessionId) {
		const { sessionsService } = activeSession;
		if (sessionsService === void 0) return void 0;
		try {
			const snapshot = sessionsService.list.getSnapshot();
			const id = resolveSessionId(sessionId);
			return snapshot?.byId?.[id]?.cwd ?? void 0;
		} catch {
			return;
		}
	}
	/** 每个会话独立的 intake 序号；新任务只取消同一会话里的旧任务。 */
	const intakeSeqBySession = /* @__PURE__ */ new Map();
	function nextIntakeSeq(sessionId) {
		const key = sessionId ?? "__unbound__";
		const next = (intakeSeqBySession.get(key) ?? 0) + 1;
		intakeSeqBySession.set(key, next);
		while (intakeSeqBySession.size > 32) {
			const oldest = intakeSeqBySession.keys().next().value;
			if (oldest === void 0) break;
			intakeSeqBySession.delete(oldest);
		}
		return next;
	}
	function peekIntakeSeq(sessionId) {
		return intakeSeqBySession.get(sessionId ?? "__unbound__") ?? 0;
	}
	/** 当前会话输入 phase（adjudicating/submitting 视为忙——原生 drop 会拒绝）。 */
	function currentSessionPhase(sessionId) {
		try {
			const svc = activeSession.sessionsService;
			if (svc === void 0 || sessionId === void 0) return void 0;
			const binding = svc.binding?.(sessionId);
			const conversation = typeof activeCtx?.get === "function" ? activeCtx.get("conversation") : activeCtx?.conversation;
			const scope = binding?.ctx ?? svc.scope?.(sessionId);
			return ((scope === void 0 ? void 0 : conversation?.input?.for?.(scope)?.state) ?? binding?.hooks?.input ?? svc.provideInfo?.(sessionId)?.hooks?.input)?.getSnapshot?.()?.phase;
		} catch {
			return;
		}
	}
	/** 等原会话结束 admission 事务后重试定向挂载；超时后由接口再次裁决。 */
	function waitForSessionIdle(sessionId, timeoutMs = 15e3, signal) {
		return new Promise((resolve) => {
			const busy = (phase) => phase === "adjudicating" || phase === "submitting";
			if (signal?.aborted || !busy(currentSessionPhase(sessionId))) {
				resolve();
				return;
			}
			const deadline = Date.now() + timeoutMs;
			const finish = () => {
				clearInterval(timer);
				signal?.removeEventListener("abort", finish);
				resolve();
			};
			const timer = setInterval(() => {
				const phase = currentSessionPhase(sessionId);
				if (!busy(phase) || Date.now() > deadline) finish();
			}, 250);
			signal?.addEventListener("abort", finish, { once: true });
		});
	}
	const pendingIntakes = /* @__PURE__ */ new Map();
	/** Retain the original session until conversion settles; re-entry cancels only that session. */
	function beginIntake(sessionId) {
		pendingIntakes.get(sessionId)?.release();
		const controller = new AbortController();
		const reference = activeSession.sessionsService?.retain?.(sessionId, {
			source: "dsh-attachment-formats",
			signal: controller.signal
		});
		let released = false;
		const operation = {
			signal: controller.signal,
			ready: reference?.ready,
			release() {
				if (released) return;
				released = true;
				controller.abort();
				reference?.release();
				if (pendingIntakes.get(sessionId) === operation) pendingIntakes.delete(sessionId);
			}
		};
		pendingIntakes.set(sessionId, operation);
		return operation;
	}
	/** Stop asynchronous client work before a plugin disable/reload releases its services. */
	function disposeIntakes() {
		for (const operation of pendingIntakes.values()) operation.release();
	}
	function contextBudgetChars(explicitSessionId) {
		const { sessionsService } = activeSession;
		const sessionId = resolveSessionId(explicitSessionId);
		if (sessionsService === void 0 || sessionId === void 0) return void 0;
		try {
			const snapshot = (sessionsService.binding(sessionId)?.session?.projections?.faceOf?.("contextPressure"))?.getSnapshot?.();
			if (snapshot === null || snapshot === void 0 || typeof snapshot !== "object") return void 0;
			const windowTokens = snapshot.contextWindow;
			const usedTokens = Number.isFinite(snapshot.projectedTokens) ? snapshot.projectedTokens : snapshot.surfaceTokens;
			if (!Number.isFinite(windowTokens) || !Number.isFinite(usedTokens)) return void 0;
			const reserve = Math.max(2e3, windowTokens * .15);
			const remaining = windowTokens - usedTokens - reserve;
			if (remaining <= 0) return 4e3;
			return Math.max(4e3, Math.floor(remaining * 1.5));
		} catch {
			return;
		}
	}
	function currentDirectLimit(sessionId) {
		const budget = contextBudgetChars(sessionId);
		return budget === void 0 ? DIRECT_TEXT_CHARS : Math.min(DIRECT_TEXT_CHARS, budget);
	}

//#endregion
//#region src/client/ui/styles.js
	function injectStyles() {
		if (document.getElementById("dsh-attachment-formats-styles")) return;
		const el = document.createElement("style");
		el.id = "dsh-attachment-formats-styles";
		el.textContent = [
			".dshaf-btn{width:32px;height:32px;color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;border-radius:999px;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".dshaf-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}",
			".dshaf-btn:focus-visible{outline:2px solid var(--dsw-alias-label-tertiary);outline-offset:-2px}",
			".dshaf-dock{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));max-width:calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));margin:0 auto;padding:0 var(--dsh-composer-dock-inset);flex:none}",
			".dshaf-bar{background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 92%, var(--dsw-alias-label-primary,#e6e8ee));border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.4));border-radius:12px;align-items:center;gap:10px;min-height:36px;margin:0 auto;padding:4px 10px 4px 12px;display:flex}",
			".dshaf-bar-error{border-color:var(--dsw-alias-state-error-primary)}",
			".dshaf-lead{color:var(--dsw-alias-label-tertiary);flex:none;width:16px;place-items:center;display:grid}",
			".dshaf-spinner{box-sizing:border-box;width:14px;height:14px;border:2px solid var(--dsw-alias-label-tertiary);border-top-color:transparent;border-radius:50%;animation:dshaf-spin .8s linear infinite;display:inline-block}",
			"@keyframes dshaf-spin{to{transform:rotate(360deg)}}",
			".dshaf-text{min-width:0;flex-direction:column;flex:1;display:flex}",
			".dshaf-label{color:var(--dsw-alias-label-primary);white-space:nowrap;text-overflow:ellipsis;font-size:13px;line-height:18px;overflow:hidden}",
			".dshaf-detail{color:var(--dsw-alias-label-secondary);white-space:nowrap;text-overflow:ellipsis;font-size:12px;line-height:16px;overflow:hidden}",
			".dshaf-close{width:24px;height:24px;color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;border-radius:999px;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".dshaf-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}",
			".dshaf-chipbar{box-sizing:border-box;background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 92%, var(--dsw-alias-label-primary,#e6e8ee));border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.35));border-radius:12px;box-shadow:0 1px 8px rgba(0,0,0,.12);align-items:center;gap:8px;min-height:44px;max-height:96px;overflow-y:auto;margin:0 auto 8px;padding:7px 10px;display:flex;flex-wrap:wrap}",
			".dshaf-chipbar-hint{color:var(--dsw-alias-label-tertiary,#8b93a5);flex:none;font-size:11px;font-weight:500;letter-spacing:.02em;line-height:30px;padding-left:4px;padding-right:2px;text-transform:uppercase}",
			".dshaf-chip{background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 80%, var(--dsw-alias-label-primary,#e6e8ee));border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.3));border-radius:8px;align-items:center;gap:7px;max-width:320px;height:28px;padding:0 6px 0 10px;display:inline-flex}",
			".dshaf-chip:hover{border-color:var(--dsw-alias-border-l2,rgba(127,140,160,.55))}",
			".dshaf-chip-icon{flex:none;font-size:12px;line-height:1;opacity:.9}",
			".dshaf-chip-text{min-width:0;align-items:baseline;gap:6px;display:flex}",
			".dshaf-chip-name{color:var(--dsw-alias-label-primary,#e6e8ee);white-space:nowrap;text-overflow:ellipsis;font-size:12px;font-weight:450;line-height:28px;max-width:200px;overflow:hidden}",
			".dshaf-chip-meta{color:var(--dsw-alias-label-tertiary,#8b93a5);white-space:nowrap;font-size:11px;line-height:28px;font-variant-numeric:tabular-nums;font-feature-settings:\"tnum\"}",
			".dshaf-chip-remove{width:20px;height:20px;color:var(--dsw-alias-label-tertiary,#8b93a5);cursor:pointer;background:0 0;border:none;border-radius:999px;flex:none;justify-content:center;align-items:center;padding:0;font-size:10px;line-height:1;display:inline-flex}",
			".dshaf-chip-remove:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.12));color:var(--dsw-alias-label-primary,#e6e8ee)}",
			".dshaf-chip-send{border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary,#4c8dff) 55%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4c8dff) 16%, var(--dsw-specific-input-major,#1f2430));color:var(--dsw-alias-state-business-primary,#7fb0ff);cursor:pointer;border-radius:10px;flex:none;height:30px;padding:0 14px;font-size:12px;font-weight:600;line-height:28px}",
			".dshaf-chip-send:hover{background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4c8dff) 28%, var(--dsw-specific-input-major,#1f2430))}",
			".dshaf-settings{display:flex;flex-direction:column;gap:12px;max-width:760px}",
			".dshaf-settings-head{display:flex;justify-content:space-between;align-items:center;gap:12px}",
			".dshaf-settings-title{min-width:0;flex-direction:column;display:flex}",
			".dshaf-settings-name{color:var(--dsw-alias-label-primary,#e6e8ee);font-size:15px;font-weight:600;line-height:22px}",
			".dshaf-settings-sub{color:var(--dsw-alias-label-secondary,#aab0bd);font-size:12px;line-height:18px}",
			".dshaf-settings-btn{border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.4));background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 88%, var(--dsw-alias-label-primary,#e6e8ee));color:var(--dsw-alias-label-primary,#e6e8ee);cursor:pointer;border-radius:8px;flex:none;height:30px;padding:0 12px;font-size:12px;line-height:28px}",
			".dshaf-settings-btn:hover{border-color:var(--dsw-alias-border-l2,rgba(127,140,160,.65))}",
			".dshaf-settings-btn:disabled{opacity:.5;cursor:default}",
			".dshaf-settings-error{color:var(--dsw-alias-state-error-primary,#ff6b6b);font-size:12px;line-height:18px}",
			".dshaf-settings-note{color:var(--dsw-alias-state-success-primary,#3fb950);font-size:12px;line-height:18px}",
			".dshaf-settings-empty{color:var(--dsw-alias-label-secondary,#aab0bd);font-size:13px;line-height:20px;border:1px dashed var(--dsw-alias-border-l1,rgba(127,140,160,.4));border-radius:10px;padding:16px}",
			".dshaf-settings-list{flex-direction:column;gap:8px;display:flex}",
			".dshaf-settings-row{border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.4));background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 90%, var(--dsw-alias-label-primary,#e6e8ee));border-radius:10px;justify-content:space-between;align-items:center;gap:12px;padding:8px 12px;display:flex}",
			".dshaf-settings-rowtext{min-width:0;flex-direction:column;flex:1;display:flex}",
			".dshaf-settings-rowname{color:var(--dsw-alias-label-primary,#e6e8ee);white-space:nowrap;text-overflow:ellipsis;font-size:13px;font-weight:500;line-height:20px;overflow:hidden}",
			".dshaf-settings-rowmeta{color:var(--dsw-alias-label-tertiary,#8b93a5);white-space:nowrap;text-overflow:ellipsis;font-size:11px;line-height:16px;overflow:hidden}",
			".dshaf-settings-group{border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.25));border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:12px;background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 94%, var(--dsw-alias-label-primary,#e6e8ee))}",
			".dshaf-settings-group-title{color:var(--dsw-alias-label-primary,#e6e8ee);font-size:13px;font-weight:600;line-height:20px}",
			".dshaf-settings-field{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
			".dshaf-settings-label{color:var(--dsw-alias-label-secondary,#aab0bd);font-size:12px;line-height:20px;min-width:90px}",
			".dshaf-settings-select{flex:1;min-width:160px;height:30px;border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.35));border-radius:8px;background:var(--dsw-specific-input-major,#1f2430);color:var(--dsw-alias-label-primary,#e6e8ee);padding:0 8px;font-size:12px}",
			".dshaf-settings-input{flex:1;min-width:160px;height:30px;border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.35));border-radius:8px;background:var(--dsw-specific-input-major,#1f2430);color:var(--dsw-alias-label-primary,#e6e8ee);padding:0 10px;font-size:12px}",
			".dshaf-settings-input::placeholder{color:var(--dsw-alias-label-tertiary,#8b93a5)}",
			".dshaf-settings-subgroup{border-left:2px solid var(--dsw-alias-border-l1,rgba(127,140,160,.2));padding-left:12px;margin-left:2px;display:flex;flex-direction:column;gap:8px}",
			".dshaf-settings-hint{color:var(--dsw-alias-label-tertiary,#8b93a5);font-size:11px;line-height:16px}",
			".dshaf-settings-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#aab0bd);cursor:pointer}",
			".dshaf-chip-clickable{cursor:pointer}",
			".dshaf-chip-clickable:hover{background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 70%, var(--dsw-alias-label-primary,#e6e8ee))}",
			".dshaf-lightbox{position:fixed;inset:0;z-index:1000;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.55));backdrop-filter:var(--dsw-mask-blur,blur(4px));display:flex;align-items:center;justify-content:center;padding:24px}",
			".dshaf-lightbox-body{background:var(--dsw-specific-input-major,#1f2430);border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.4));border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.35);max-width:min(920px,92vw);max-height:88vh;display:flex;flex-direction:column;overflow:hidden}",
			".dshaf-lightbox-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;color:var(--dsw-alias-label-primary,#e6e8ee);font-size:13px;flex:none}",
			".dshaf-lightbox-close{width:26px;height:26px;color:var(--dsw-alias-label-tertiary,#8b93a5);cursor:pointer;background:0 0;border:none;border-radius:999px;display:inline-flex;align-items:center;justify-content:center}",
			".dshaf-lightbox-close:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.12));color:var(--dsw-alias-label-primary,#e6e8ee)}",
			".dshaf-lightbox-img{display:block;max-width:100%;max-height:70vh;object-fit:contain;margin:0 auto;background:#fff}",
			".dshaf-lightbox-nav{display:flex;justify-content:center;gap:10px;padding:10px;flex:none}",
			".dshaf-lightbox-nav button{border:1px solid var(--dsw-alias-border-l1,rgba(127,140,160,.4));background:color-mix(in srgb, var(--dsw-specific-input-major,#1f2430) 88%, var(--dsw-alias-label-primary,#e6e8ee));color:var(--dsw-alias-label-primary,#e6e8ee);cursor:pointer;border-radius:8px;height:28px;padding:0 12px;font-size:12px}",
			".dshaf-lightbox-nav button:disabled{opacity:.4;cursor:default}",
			"@media (prefers-reduced-motion: reduce){.dshaf-spinner{animation:none}}"
		].join("\n");
		document.head.appendChild(el);
	}

//#endregion
//#region src/client/bus.js
	const busBySession = /* @__PURE__ */ new Map();
	function getBusState(sessionId = currentSessionId()) {
		return busBySession.get(sessionId) ?? null;
	}
	const busListeners = /* @__PURE__ */ new Set();
	function setBus(patch, sessionId = currentSessionId()) {
		if (patch === null) busBySession.delete(sessionId);
		else busBySession.set(sessionId, {
			seq: Date.now(),
			...patch
		});
		for (const listener of busListeners) listener();
	}
	function subscribeBus(listener) {
		busListeners.add(listener);
		return () => {
			busListeners.delete(listener);
		};
	}
	function useBusState(sessionId) {
		return useSyncExternalStore(subscribeBus, () => getBusState(sessionId), () => null);
	}
	const chipsBySession = /* @__PURE__ */ new Map();
	const EMPTY_CHIPS = {
		sessionId: void 0,
		items: []
	};
	function getChipsState(sessionId) {
		return chipsBySession.get(sessionId) ?? EMPTY_CHIPS;
	}
	const chipsListeners = /* @__PURE__ */ new Set();
	function setChips(items, sessionId) {
		if (items.length === 0) chipsBySession.delete(sessionId);
		else chipsBySession.set(sessionId, {
			sessionId,
			items
		});
		for (const listener of chipsListeners) listener();
	}
	function subscribeChips(listener) {
		chipsListeners.add(listener);
		return () => {
			chipsListeners.delete(listener);
		};
	}
	function useChipsState(sessionId) {
		return useSyncExternalStore(subscribeChips, () => getChipsState(sessionId), () => EMPTY_CHIPS);
	}
	let chipSeq = 0;
	function addChips(entries, sessionId) {
		const next = [...getChipsState(sessionId).items];
		for (const entry of entries) next.push({
			key: `chip-${++chipSeq}`,
			chars: entry.text.length,
			...entry
		});
		setChips(next, sessionId);
	}
	function removeChip(key, sessionId = currentSessionId()) {
		const next = getChipsState(sessionId).items.filter((item) => item.key !== key);
		setChips(next, sessionId);
		if (next.length === 0 && getBusState(sessionId)?.phase === "done") setBus(null, sessionId);
	}

//#endregion
//#region src/client/official-face.js
	function conversationFace() {
		const ctx = activeCtx;
		if (ctx === null || ctx === void 0) return void 0;
		try {
			return typeof ctx.get === "function" ? ctx.get("conversation") : ctx.conversation;
		} catch {
			return;
		}
	}
	function inputShellOf(sessionId) {
		if (sessionId === void 0) return void 0;
		try {
			const scope = activeSession.sessionsService?.scope?.(sessionId);
			if (scope === void 0) return void 0;
			return conversationFace()?.input?.for?.(scope);
		} catch {
			return;
		}
	}
	/**
	* 经官方面把附件挂入指定会话；旧版仅支持图片。
	* Returns the created draft attachment ids so callers can follow the host upload gate.
	* @returns {{ok: boolean|null, ids: string[]}} ok: true=成功；false=面可用但被拒（忙）；null=面不可用
	*/
	function attachDraftFiles(files, sessionId) {
		const conversation = conversationFace();
		if (conversation === void 0) return {
			ok: null,
			ids: []
		};
		if (typeof sessionId !== "string" || sessionId === "") return {
			ok: null,
			ids: []
		};
		if (typeof activeSession.sessionsService?.binding === "function" && activeSession.sessionsService.binding(sessionId) === void 0) return {
			ok: null,
			ids: []
		};
		const shell = inputShellOf(sessionId);
		if (shell === void 0) return {
			ok: null,
			ids: []
		};
		const modern = typeof conversation.createDrafts === "function";
		const create = modern ? conversation.createDrafts : conversation.createDraftImages;
		const add = modern ? shell.addAttachments : shell.addImages;
		const release = modern ? conversation.releaseDraftAttachments : conversation.releaseDraftImages;
		if (typeof create !== "function" || typeof add !== "function" || typeof release !== "function") return {
			ok: null,
			ids: []
		};
		if (!modern && files.some((file) => !NATIVE_IMAGE_TYPES.has(file.type))) return {
			ok: null,
			ids: []
		};
		let created = null;
		try {
			created = modern ? create.call(conversation, sessionId, files) : create.call(conversation, files);
		} catch {
			return {
				ok: false,
				ids: []
			};
		}
		const ids = created.map((attachment) => attachment.id);
		let ok = false;
		try {
			ok = add.call(shell, ids) === true;
		} catch {
			ok = false;
		}
		if (!ok) {
			try {
				release.call(conversation, created);
			} catch {}
			return {
				ok: false,
				ids: []
			};
		}
		return {
			ok: true,
			ids
		};
	}
	/**
	* 经官方面把附件挂入指定会话；旧版仅支持图片。
	* @returns {boolean|null} true=成功；false=面可用但被拒（忙）；null=面不可用
	*/
	function attachFilesOfficially(files, sessionId) {
		return attachDraftFiles(files, sessionId).ok;
	}
	/**
	* 经官方 setDraft 把文本块并入草稿（机器正规写路径，plain 相才接受）。
	* @returns {boolean|null} true=已并入；false=忙/命令认领中；null=面不可用
	*/
	function mergeDraftBlocksOfficially(blocks, sessionId) {
		const shell = inputShellOf(sessionId);
		if (shell === void 0 || typeof shell.setDraft !== "function" || shell.state === void 0) return null;
		try {
			const state = shell.state.getSnapshot();
			if (state.phase !== "plain") return false;
			const current = typeof state.draft === "string" ? state.draft : "";
			shell.setDraft(current.trim() === "" ? blocks.replace(/^\n+/, "") : current + blocks);
			return true;
		} catch {
			return null;
		}
	}

//#endregion
//#region src/client/browser-convert.js
	function loadImage(url) {
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(/* @__PURE__ */ new Error("Image decoding failed"));
			img.src = url;
		});
	}
	function canvasToPngFile(canvas, name) {
		return new Promise((resolve) => {
			canvas.toBlob((blob) => {
				if (blob === null) {
					resolve(null);
					return;
				}
				resolve(new File([blob], name, { type: "image/png" }));
			}, "image/png");
		});
	}
	function drawIntoPng(source, width, height, name) {
		const scale = Math.min(1, Math.sqrt(RASTER_PIXEL_CAP / Math.max(1, width * height)));
		const w = Math.max(1, Math.round(width * scale));
		const h = Math.max(1, Math.round(height * scale));
		const canvas = document.createElement("canvas");
		canvas.width = w;
		canvas.height = h;
		const context = canvas.getContext("2d");
		if (context === null) return Promise.resolve(null);
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, w, h);
		try {
			context.drawImage(source, 0, 0, w, h);
		} catch {
			return Promise.resolve(null);
		}
		return canvasToPngFile(canvas, name);
	}
	async function fileToPngFile(file) {
		const name = `${baseNameOf(file.name) || "image"}.png`;
		if ((file.type || "").toLowerCase() === "image/svg+xml" || extensionOf(file.name) === "svg") {
			const text = await file.text();
			const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
			try {
				const img = await loadImage(url);
				return await drawIntoPng(img, img.naturalWidth || img.width || 1024, img.naturalHeight || img.height || 1024, name);
			} finally {
				URL.revokeObjectURL(url);
			}
		}
		let bitmap = null;
		try {
			bitmap = await createImageBitmap(file);
		} catch {
			const url = URL.createObjectURL(file);
			try {
				const img = await loadImage(url);
				return await drawIntoPng(img, img.naturalWidth || img.width, img.naturalHeight || img.height, name);
			} catch {
				return null;
			} finally {
				URL.revokeObjectURL(url);
			}
		}
		try {
			return await drawIntoPng(bitmap, bitmap.width, bitmap.height, name);
		} finally {
			bitmap.close();
		}
	}
	function countReplacement(text) {
		let count = 0;
		for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 65533) count += 1;
		return count;
	}
	async function fileToText(file) {
		if (file.size > 2097152) throw new Error(`Text file too large (over ${Math.round(MAX_TEXT_BYTES / 1024 / 1024)}MB), not attached`);
		const bytes = new Uint8Array(await file.arrayBuffer());
		const head = bytes.subarray(0, Math.min(8192, bytes.length));
		let nuls = 0;
		for (const byte of head) if (byte === 0) nuls += 1;
		if (nuls > head.length * .02) throw new Error("File looks like binary content, not attached as text");
		let text = new TextDecoder("utf-8").decode(bytes);
		const utf8Broken = countReplacement(text);
		if (utf8Broken > Math.min(64, Math.max(8, text.length * .005))) try {
			const alt = new TextDecoder("gb18030").decode(bytes);
			if (countReplacement(alt) < utf8Broken) text = alt;
		} catch {}
		if (text.length > 3e5) text = `${text.slice(0, MAX_TEXT_CHARS)}\n…[Content too long, truncated]`;
		return text;
	}
	/** 浏览器本地 SHA-256（完整内容哈希，供 host 同源判定；不可用时返回 null）。 */
	async function fileSha256(file) {
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const digest = await crypto.subtle.digest("SHA-256", bytes);
			return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
		} catch {
			return null;
		}
	}
	/**
	* 工作区零拷贝：按「文件名 + 字节数 + 完整 SHA-256」询问主机是否有
	* 同源文件（P2-1）。name+size 只是候选过滤，哈希相等才算同源——
	* 同名同大小的不同内容绝不挂成 workspace ref。
	*/
	async function resolveWorkspaceRef(file, cwd, sessionId, signal) {
		try {
			const hash = await fileSha256(file);
			if (hash === null) return null;
			const params = new URLSearchParams({
				name: file.name,
				size: String(file.size),
				hash
			});
			if (cwd !== void 0) params.set("cwd", cwd);
			if (sessionId !== void 0) params.set("sessionId", sessionId);
			const response = await fetch(`/api/attach-formats/resolve?${params.toString()}`, { signal: signal === void 0 ? AbortSignal.timeout(4e3) : AbortSignal.any([signal, AbortSignal.timeout(4e3)]) });
			if (!response.ok) return null;
			const payload = await response.json();
			if (payload?.ok !== true || payload?.found !== true || typeof payload.rel !== "string") return null;
			return payload.rel;
		} catch {
			return null;
		}
	}
	async function convertRemote(file, kind, cwd, sessionId, directLimit, hooks = {}) {
		hooks.signal?.throwIfAborted();
		const params = new URLSearchParams({
			name: file.name,
			kind
		});
		if (cwd !== void 0) params.set("cwd", cwd);
		if (sessionId !== void 0) params.set("sessionId", sessionId);
		if (Number.isFinite(directLimit)) params.set("directLimitChars", String(directLimit));
		if (typeof hooks.jobId === "string") params.set("jobId", hooks.jobId);
		let response;
		try {
			response = await new Promise((resolve, reject) => {
				const xhr = new XMLHttpRequest();
				const onAbort = () => {
					xhr.abort();
					reject(hooks.signal.reason);
				};
				xhr.onloadend = () => hooks.signal?.removeEventListener("abort", onAbort);
				hooks.signal?.addEventListener("abort", onAbort, { once: true });
				xhr.open("POST", `${ROUTE_PATH}?${params.toString()}`);
				xhr.responseType = "text";
				xhr.setRequestHeader("content-type", "application/octet-stream");
				if (typeof hooks.onUploadPercent === "function") xhr.upload.onprogress = (event) => {
					if (event.lengthComputable) hooks.onUploadPercent(Math.min(99, Math.round(event.loaded / event.total * 90)));
				};
				xhr.onload = () => resolve({
					ok: xhr.status >= 200 && xhr.status < 300,
					status: xhr.status,
					text: xhr.response
				});
				xhr.onerror = () => reject(/* @__PURE__ */ new Error("network"));
				xhr.send(file);
			});
		} catch {
			throw new Error("Conversion service unavailable (host plugin not loaded?)");
		}
		if (!response.ok) throw new Error(`Conversion service error (HTTP ${response.status})`);
		const payload = JSON.parse(response.text);
		if (!payload || payload.ok !== true) throw new Error(payload?.error?.message ?? "Conversion service returned an error");
		const result = Array.isArray(payload.results) ? payload.results[0] : null;
		if (result === null || result === void 0) throw new Error("Conversion service returned no result");
		if (result.kind === "error") throw new Error(result.error?.message ?? "Conversion failed");
		return result;
	}

//#endregion
//#region src/client/intake.js
	function injectTexts(notes, sessionId = currentSessionId()) {
		const el = composerTextarea(sessionId);
		if (el === null) return false;
		const blocks = notes.map(({ name, text, note, raw }) => raw ? `\n\n${text}` : note ? `\n\n[Attachment note: ${name}]\n${text}` : `\n\n[Attachment: ${name}]\n${text}`).join("");
		const current = el.value;
		const next = current.trim() === "" ? blocks.replace(/^\n+/, "") : current + blocks;
		const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
		if (typeof setter !== "function") return false;
		setter.call(el, next);
		if (el.value !== next) return false;
		el.setSelectionRange(next.length, next.length);
		el.dispatchEvent(new Event("input", { bubbles: true }));
		try {
			el.focus({ preventScroll: false });
		} catch {}
		return true;
	}
	/** How long to wait for the host to stage the attached files before giving up. */
	const UPLOAD_WAIT_TIMEOUT_MS = 12e4;
	/**
	* State of the host's staged uploads for the given draft attachment ids.
	* Host >= 0.3 exposes `conversation.fileUploads` and rejects a submit while any attached file is
	* still uploading; older hosts have no such store (and wait for uploads on their own).
	* @returns {{state: "ready"|"pending"|"error", message?: string}|null}
	*/
	function draftUploadsState(ids) {
		if (ids.length === 0) return null;
		const store = conversationFace()?.fileUploads;
		if (store === void 0 || store === null || typeof store.getSnapshot !== "function") return null;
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
			if (upload === void 0) {
				pending = true;
				continue;
			}
			if (upload.status === "error") message = upload.message || upload.reason || "upload failed";
			else if (upload.status !== "ready") pending = true;
		}
		if (message !== null) return {
			state: "error",
			message
		};
		return { state: pending ? "pending" : "ready" };
	}
	const uploadWaits = /* @__PURE__ */ new Map();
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
				setBus({
					phase: "error",
					label: "File upload failed",
					detail: failure
				}, sessionId);
				return;
			}
			setTimeout(() => {
				if (!submitDraftNatively(sessionId)) setBus({
					phase: "error",
					label: "Could not send the message",
					detail: "The composer is not available; press Enter to send the message again"
				}, sessionId);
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
			try {
				el.focus({ preventScroll: false });
			} catch {}
			el.dispatchEvent(new KeyboardEvent("keydown", {
				key: "Enter",
				code: "Enter",
				keyCode: 13,
				which: 13,
				bubbles: true,
				cancelable: true
			}));
			return true;
		}
		const shell = inputShellOf(sessionId);
		if (shell !== void 0 && typeof shell.submit === "function") try {
			shell.submit();
			return true;
		} catch {}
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
				const attachedKeys = new Set(fileCards.map((item) => item.key));
				setChips(mine.filter((item) => !attachedKeys.has(item.key)), sessionId);
			}
		}
		const textItems = attachedNative ? textCards : mine.filter((item) => item.kind !== "note");
		if (textItems.length > 0) {
			const blocks = textItems.map((item) => item.raw ? `\n\n${item.text}` : item.note ? `\n\n[Attachment note: ${item.name}]\n${item.text}` : `\n\n[Attachment: ${item.name}]\n${item.text}`).join("");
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
				const el = composerTextarea(sessionId);
				if (el === null || el.disabled || el.readOnly) return false;
				const phase = currentSessionPhase(sessionId);
				if (phase === "adjudicating" || phase === "submitting" || phase === "claimed") return false;
				if (!injectTexts(textItems.map((item) => ({
					name: item.name,
					text: item.text,
					note: item.kind === "note",
					raw: item.kind === "card" || item.kind === "ref"
				})), sessionId)) {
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
				waitForUploadsThenSubmit(sessionId, attachedIds);
				return false;
			}
			if (uploads !== null && uploads.state === "error") {
				setBus({
					phase: "error",
					label: "File upload failed",
					detail: uploads.message
				}, sessionId);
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
		if (sessionId === void 0 || !composerReady(sessionId)) {
			updateStatus({
				phase: "error",
				label: "Cannot accept attachments",
				detail: "Select/create a workspace first, and wait for the current reply to finish before trying again"
			});
			return;
		}
		try {
			operation = beginIntake(sessionId);
			if (operation.ready !== void 0) await operation.ready;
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
						case "native-image":
							images.push(file);
							break;
						case "browser-image": {
							updateStatus({
								phase: "working",
								label: file.name,
								detail: "Converting to images…"
							});
							const png = await fileToPngFile(file);
							if (png !== null) images.push(png);
							else throw new Error("Image decoding failed, not attached");
							break;
						}
						case "text": {
							if (file.size > 16777216) throw new Error(`File too large (over ${Math.round(MAX_CACHE_BYTES / 1024 / 1024)}MB), not attached`);
							if (file.size > 524288) {
								updateStatus({
									phase: "working",
									label: file.name,
									detail: "Checking for the same file in the workspace…"
								});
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
							if (file.size <= 2097152) {
								updateStatus({
									phase: "working",
									label: file.name,
									detail: "Reading text…"
								});
								const text = await fileToText(file);
								if (text.length <= directLimit) {
									chips.push({
										name: file.name,
										kind: "text",
										text,
										file
									});
									break;
								}
								if (text.length <= 8e4) budgetTiered = true;
								updateStatus({
									phase: "working",
									label: file.name,
									detail: text.length <= 8e4 ? "Low context, spilling to cache and building an index…" : "Large document, spilling to cache and building an index…"
								});
								const cached = await convertRemote(file, "text-cache", cwd, sessionId, directLimit, { signal });
								if (cached.kind === "index") chips.push({
									name: file.name,
									kind: "card",
									text: cached.card,
									file,
									chars: cached.charCount ?? cached.card.length,
									tagExtra: text.length <= 8e4 ? "Low context" : void 0
								});
								else if (cached.kind === "text") chips.push({
									name: file.name,
									kind: "text",
									text: cached.text,
									file,
									chars: cached.charCount ?? cached.text.length
								});
								else throw new Error("Failed to spill the long text to cache");
								break;
							}
							updateStatus({
								phase: "working",
								label: file.name,
								detail: "Large document, uploading, spilling to cache and building an index…"
							});
							const cached = await convertRemote(file, "text-cache", cwd, sessionId, directLimit, { signal });
							if (cached.kind === "index") chips.push({
								name: file.name,
								kind: "card",
								text: cached.card,
								file,
								chars: cached.charCount ?? cached.card.length
							});
							else if (cached.kind === "text") chips.push({
								name: file.name,
								kind: "text",
								text: cached.text,
								file,
								chars: cached.charCount ?? cached.text.length
							});
							else throw new Error("Failed to spill the long text to cache");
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
							const jobId = kind === "pdf" ? `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : void 0;
							let pollTimer = null;
							if (jobId !== void 0) pollTimer = setInterval(async () => {
								try {
									const p = await (await fetch(`/api/attach-formats/progress?jobId=${encodeURIComponent(jobId)}`, { signal })).json();
									if (p?.found === true && p.phase === "working" && p.label) updateStatus({
										phase: "working",
										label: file.name,
										detail: p.label
									});
								} catch {}
							}, 600);
							let result;
							try {
								result = await convertRemote(file, kind, cwd, sessionId, directLimit, {
									jobId,
									signal,
									onUploadPercent: (pct) => updateStatus({
										phase: "working",
										label: file.name,
										detail: `Uploading ${pct}%`
									})
								});
							} finally {
								if (pollTimer !== null) clearInterval(pollTimer);
							}
							if (result.kind === "images") {
								for (const image of result.images) images.push(new File([b64ToBytes(image.data)], image.name, { type: image.mediaType }));
								if (Array.isArray(result.warnings) && result.warnings.length > 0) chips.push({
									name: file.name,
									kind: "note",
									text: result.warnings.join("\n")
								});
							} else if (result.kind === "text") {
								const isVision = typeof result.engine === "string" && result.engine.includes("deepseek");
								chips.push({
									name: file.name,
									kind: "text",
									text: result.text,
									file,
									chars: result.charCount ?? result.text.length,
									tagExtra: [isVision ? "Vision" : null, result.coverage?.status === "missing-text-pages" ? "Needs review" : null].filter(Boolean).join("·") || void 0
								});
							} else if (result.kind === "index") {
								if (result.tierReason === "budget") budgetTiered = true;
								const tagExtra = [
									typeof result.engine === "string" && result.engine.includes("deepseek") ? "Vision" : void 0,
									result.tierReason === "budget" ? "Low context" : void 0,
									result.coverage?.status === "missing-text-pages" ? "Needs review" : null
								].filter(Boolean).join("·") || void 0;
								chips.push({
									name: file.name,
									kind: "card",
									text: result.card,
									file,
									chars: result.charCount ?? result.card.length,
									tagExtra,
									preview: result.hasPageImages === true && typeof result.id === "string" ? {
										id: result.id,
										pageCount: result.pageCount ?? 0
									} : null
								});
							}
							break;
						}
						case "tiff": {
							updateStatus({
								phase: "working",
								label: file.name,
								detail: "Converting to images…"
							});
							const result = await convertRemote(file, kind, cwd, sessionId, directLimit, {
								signal,
								onUploadPercent: (pct) => updateStatus({
									phase: "working",
									label: file.name,
									detail: `Uploading ${pct}%`
								})
							});
							if (result.kind === "images") {
								for (const image of result.images) images.push(new File([b64ToBytes(image.data)], image.name, { type: image.mediaType }));
								if (Array.isArray(result.warnings) && result.warnings.length > 0) chips.push({
									name: file.name,
									kind: "note",
									text: result.warnings.join("\n")
								});
							} else if (result.kind === "error") throw new Error(result.error?.message ?? "TIFF conversion failed");
							break;
						}
						default: nativeFiles.push(file);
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
				const attach = () => typeof activeSession.sessionsService?.retain === "function" && composerInput(sessionId) === null ? null : attachFilesOfficially(attachments, sessionId);
				let attached = attach();
				if (attached === false) {
					updateStatus({
						phase: "working",
						label: "Attachments ready",
						detail: "Waiting for the original session to be idle before attaching…"
					});
					await waitForSessionIdle(sessionId, 15e3, signal);
					if (signal.aborted || seq !== peekIntakeSeq(sessionId)) return;
					attached = attach();
				}
				if (attached === true) attachedCount = attachments.length;
				else {
					failedNames.push(...attachments.map((file) => file.name));
					firstError ??= attached === null ? "The attachment API of the original session is unavailable, not attached; go back to the original session and retry, or use the native upload button" : "The original session did not accept the attachments, try again later";
				}
			}
			if (chips.length > 0) addChips(chips, sessionId);
			const parts = [];
			if (attachedCount > 0) parts.push(`${attachedCount} native attachment(s)`);
			if (chips.length > 0) parts.push(`${chips.length} document card(s)`);
			if (parts.length === 0 && failedNames.length > 0) {
				updateStatus({
					phase: "error",
					label: "Attachment processing failed",
					detail: firstError ?? "Conversion failed"
				});
				return;
			}
			updateStatus({
				phase: failedNames.length > 0 ? "error" : "done",
				label: parts.length > 0 ? `Mounted ${parts.join(", ")}${failedNames.length > 0 ? `; ${failedNames.length} file(s) failed` : ""}, the composer stays clean, and everything is merged into the message when you send` : "Attachment processing complete",
				detail: firstError ?? (budgetTiered ? "Some documents became index cards because of low context (read them on demand with the read tool, or use /attach full to merge the full text)" : "")
			});
		} catch (error) {
			updateStatus({
				phase: "error",
				label: "Attachment processing failed",
				detail: error instanceof Error ? error.message : String(error)
			});
		} finally {
			if (operation?.signal.aborted && seq === peekIntakeSeq(sessionId) && getBusState(sessionId)?.phase === "working") setBus({
				phase: "error",
				label: "Attachment processing canceled",
				detail: "Go back to the original session and add the files again"
			}, sessionId);
			operation?.release();
		}
	}

//#endregion
//#region src/client/ui/components.js
	function fileUrl(id, name, sessionId) {
		const params = new URLSearchParams({
			id,
			name
		});
		const cwd = currentCwd(sessionId);
		if (cwd !== void 0) params.set("cwd", cwd);
		if (sessionId !== void 0) params.set("sessionId", sessionId);
		return `/api/attach-formats/file?${params.toString()}`;
	}
	function PreviewLightbox({ preview, onClose, sessionId }) {
		const [state, setState] = useState({
			loading: true,
			pages: [],
			idx: 0,
			error: null
		});
		useEffect(() => {
			let alive = true;
			const controller = new AbortController();
			(async () => {
				try {
					const manifest = await (await fetch(fileUrl(preview.id, "manifest.json", sessionId), { signal: controller.signal })).json();
					const pages = (Array.isArray(manifest?.files) ? manifest.files : []).filter((name) => /^pages\/p\d+\.(png|jpg)$/.test(name)).sort();
					if (!alive) return;
					if (pages.length === 0) throw new Error("This document has no page images to preview");
					setState({
						loading: false,
						pages,
						idx: 0,
						error: null
					});
				} catch (error) {
					if (alive) setState({
						loading: false,
						pages: [],
						idx: 0,
						error: error instanceof Error ? error.message : String(error)
					});
				}
			})();
			return () => {
				alive = false;
				controller.abort();
			};
		}, [preview.id, sessionId]);
		useEffect(() => {
			const onKey = (event) => {
				if (event.key === "Escape") onClose();
				else if (event.key === "ArrowLeft") setState((s) => ({
					...s,
					idx: Math.max(0, s.idx - 1)
				}));
				else if (event.key === "ArrowRight") setState((s) => ({
					...s,
					idx: Math.min(s.pages.length - 1, s.idx + 1)
				}));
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
			children: [jsxs("div", {
				className: "dshaf-lightbox-body",
				onClick: (e) => e.stopPropagation(),
				children: [
					jsxs("div", {
						className: "dshaf-lightbox-head",
						children: [jsx("span", { children: state.loading ? "Loading…" : state.error !== null ? state.error : `Page ${state.idx + 1} / ${state.pages.length}` }), jsx("button", {
							type: "button",
							className: "dshaf-lightbox-close",
							"aria-label": "Close preview",
							onClick: onClose,
							children: "✕"
						})]
					}),
					state.loading || state.error !== null ? null : jsx("img", {
						className: "dshaf-lightbox-img",
						src: fileUrl(preview.id, pageName, sessionId),
						alt: `Page ${state.idx + 1}`
					}),
					state.error === null && state.pages.length > 1 ? jsxs("div", {
						className: "dshaf-lightbox-nav",
						children: [jsx("button", {
							type: "button",
							disabled: state.idx === 0,
							onClick: () => setState((s) => ({
								...s,
								idx: s.idx - 1
							})),
							children: "Previous page"
						}), jsx("button", {
							type: "button",
							disabled: state.idx >= state.pages.length - 1,
							onClick: () => setState((s) => ({
								...s,
								idx: s.idx + 1
							})),
							children: "Next page"
						})]
					}) : null
				]
			})]
		});
	}
	function ChipPill({ item, onPreview, sessionId }) {
		const tag = item.kind === "card" ? "Index" : item.kind === "note" ? "Note" : item.kind === "ref" ? "Reference" : "Full text";
		const base = item.chars >= 1e3 ? `${(item.chars / 1e3).toFixed(1)}k chars · ${tag}` : `${item.chars} chars · ${tag}`;
		const meta = item.tagExtra === void 0 ? base : `${base} · ${item.tagExtra}`;
		const icon = item.kind === "card" ? "🗂" : item.kind === "ref" ? "📎" : "📄";
		const clickable = item.kind === "card" && item.preview !== null && item.preview !== void 0;
		return jsxs("div", {
			className: clickable ? "dshaf-chip dshaf-chip-clickable" : "dshaf-chip",
			title: clickable ? `${item.name} (${tag}) — click to preview page images` : `${item.name} (${tag})`,
			role: clickable ? "button" : void 0,
			tabIndex: clickable ? 0 : void 0,
			onClick: clickable ? () => onPreview(item.preview) : void 0,
			onKeyDown: clickable ? (e) => {
				if (e.key === "Enter" || e.key === " ") onPreview(item.preview);
			} : void 0,
			children: [
				jsx("span", {
					className: "dshaf-chip-icon",
					children: icon
				}),
				jsxs("span", {
					className: "dshaf-chip-text",
					children: [jsx("span", {
						className: "dshaf-chip-name",
						children: item.name
					}), jsx("span", {
						className: "dshaf-chip-meta",
						children: meta
					})]
				}),
				jsx("button", {
					type: "button",
					className: "dshaf-chip-remove",
					"aria-label": `Remove ${item.name}`,
					title: "Remove",
					onClick: (e) => {
						e.stopPropagation();
						removeChip(item.key, sessionId);
					},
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
		const showStatus = state !== null && !(mine.length > 0 && state.phase === "done");
		useEffect(() => {
			if (state === null || state.phase !== "done" || mine.length > 0) return;
			const timer = setTimeout(() => setBus(null, sessionId), 3e3);
			return () => clearTimeout(timer);
		}, [
			state?.seq,
			state?.phase,
			mine.length,
			sessionId
		]);
		if (state === null && mine.length === 0) return null;
		const error = state !== null && state.phase === "error";
		return jsx("div", {
			className: "dshaf-dock",
			children: [
				mine.length > 0 ? jsxs("div", {
					className: "dshaf-chipbar",
					children: [
						jsx("span", {
							className: "dshaf-chipbar-hint",
							children: "Attachments"
						}),
						...mine.map((item) => jsx(ChipPill, {
							item,
							onPreview: setPreviewItem,
							sessionId
						}, item.key)),
						jsx("button", {
							type: "button",
							className: "dshaf-chip-send",
							title: "Merge the document cards into the message and send",
							onClick: () => sendChipsNow(sessionId),
							children: "Send"
						})
					]
				}, "chips") : null,
				showStatus ? jsx("div", {
					"data-dshaf-phase": state.phase,
					children: jsxs("div", {
						className: `dshaf-bar${error ? " dshaf-bar-error" : ""}`,
						children: [
							jsx("span", {
								className: "dshaf-lead",
								children: state.phase === "working" ? jsx("span", {
									className: "dshaf-spinner",
									"aria-hidden": true
								}) : error ? "⚠" : "✓"
							}),
							jsxs("div", {
								className: "dshaf-text",
								children: [jsx("div", {
									className: "dshaf-label",
									children: state.label
								}), state.detail ? jsx("div", {
									className: "dshaf-detail",
									children: state.detail
								}) : null]
							}),
							error ? jsx("button", {
								type: "button",
								className: "dshaf-close",
								"aria-label": "Close notice",
								onClick: () => setBus(null, sessionId),
								children: "✕"
							}) : null
						]
					})
				}, "status") : null,
				previewItem !== null ? jsx(PreviewLightbox, {
					preview: previewItem,
					sessionId,
					onClose: () => setPreviewItem(null)
				}, "lightbox") : null
			]
		});
	}
	function AttachButton({ sessionId }) {
		const inputRef = useRef(null);
		return jsxs(Fragment, { children: [jsx("input", {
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
				if (files.length > 0) intake(files, sessionId);
			}
		}), jsx(Tooltip, {
			label: "Add attachment (image / PDF / Word / Excel / PPT / text · code)",
			side: "top",
			delayMs: 500,
			children: jsx("button", {
				type: "button",
				className: "dshaf-btn",
				"aria-label": "Add attachment",
				title: sessionId === void 0 ? "Add attachment" : void 0,
				onMouseDown: (event) => {
					event.preventDefault();
				},
				onClick: () => {
					inputRef.current?.click();
				},
				children: jsx(IconPaperclipOutline16, { size: 14 })
			})
		})] });
	}

//#endregion
//#region src/client/ui/settings-ui.js
	const SETTINGS_NS = "attachment-formats";
	function officialScope() {
		try {
			const ctx = activeCtx;
			if (!ctx) return null;
			const svc = ctx.settingsScope ?? ctx.get?.("settingsScope") ?? ctx.get?.("settings");
			if (!svc || typeof svc.bind !== "function") return null;
			return svc.bind({ namespace: SETTINGS_NS });
		} catch {
			return null;
		}
	}
	function CacheSettings() {
		const [state, setState] = useState({
			loading: true,
			docs: [],
			sizeBytes: 0,
			error: null,
			busy: null
		});
		const [cfg, setCfg] = useState(null);
		const [cfgSaving, setCfgSaving] = useState(false);
		const [cfgError, setCfgError] = useState(null);
		const [cfgNote, setCfgNote] = useState(null);
		const cfgRevisionRef = useRef(0);
		const refresh = useCallback(async () => {
			setState((current) => ({
				...current,
				loading: true,
				error: null
			}));
			try {
				const cwd = currentCwd();
				const sessionId = currentSessionId();
				const params = new URLSearchParams();
				if (cwd !== void 0) params.set("cwd", cwd);
				if (sessionId !== void 0) params.set("sessionId", sessionId);
				const query = params.toString();
				const url = `/api/attach-formats/cache${query === "" ? "" : `?${query}`}`;
				const payload = await (await fetch(url)).json();
				if (payload?.ok !== true) throw new Error(payload?.error?.message ?? "Failed to read the cache");
				setState({
					loading: false,
					docs: payload.docs ?? [],
					sizeBytes: payload.sizeBytes ?? 0,
					error: null,
					busy: null
				});
			} catch (error) {
				setState({
					loading: false,
					docs: [],
					sizeBytes: 0,
					error: error instanceof Error ? error.message : String(error),
					busy: null
				});
			}
		}, []);
		const refreshCfg = useCallback(async () => {
			const scope = officialScope();
			if (scope) try {
				const snap = typeof scope.getSnapshot === "function" ? scope.getSnapshot() : scope;
				if (snap && snap.status === "unavailable") throw new Error("not-exposed");
				const value = snap?.value ?? snap?.user ?? snap;
				if (value && typeof value === "object" && (value.engine !== void 0 || value.ocr !== void 0)) {
					setCfg(value);
					cfgRevisionRef.current = typeof snap.revision === "number" ? snap.revision : 0;
					return;
				}
			} catch {}
			try {
				const cwd = currentCwd();
				const sessionId = currentSessionId();
				const params = new URLSearchParams();
				if (cwd !== void 0) params.set("cwd", cwd);
				if (sessionId !== void 0) params.set("sessionId", sessionId);
				const url = `/api/attach-formats/settings${params.toString() ? `?${params}` : ""}`;
				const p = await (await fetch(url)).json();
				if (p?.ok === true && p.config) {
					setCfg(p.config);
					cfgRevisionRef.current = typeof p.revision === "number" ? p.revision : 0;
				}
			} catch {}
		}, []);
		useEffect(() => {
			refresh();
			refreshCfg();
		}, [refresh, refreshCfg]);
		const act = useCallback(async (path, body = {}) => {
			setState((current) => ({
				...current,
				busy: path
			}));
			try {
				const payload = await (await fetch(path, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						cwd: currentCwd(),
						sessionId: currentSessionId(),
						...body
					})
				})).json();
				if (payload?.ok !== true) throw new Error(payload?.error?.message ?? "Operation failed");
			} catch (error) {
				setState((current) => ({
					...current,
					error: error instanceof Error ? error.message : String(error)
				}));
			} finally {
				await refresh();
			}
		}, [refresh]);
		const saveCfg = useCallback(async (patch) => {
			setCfgSaving(true);
			setCfgError(null);
			const scope = officialScope();
			if (scope) try {
				if (typeof scope.update === "function") await scope.update(patch, cfgRevisionRef.current);
				else if (typeof scope.mutate === "function") {
					const ops = [];
					for (const [k, v] of Object.entries(patch)) ops.push({
						op: "replace",
						path: k,
						value: v
					});
					await scope.mutate(ops, cfgRevisionRef.current);
				} else if (typeof scope.set === "function") for (const [k, v] of Object.entries(patch)) if (v !== null && typeof v === "object" && !Array.isArray(v)) for (const [sk, sv] of Object.entries(v)) await scope.set(`${k}.${sk}`, sv);
				else await scope.set(k, v);
				else throw new Error("no official write");
				const snap = typeof scope.getSnapshot === "function" ? scope.getSnapshot() : null;
				if (snap?.value) setCfg(snap.value);
				else setCfg((c) => ({
					...c,
					...patch
				}));
				cfgRevisionRef.current = typeof snap?.revision === "number" ? snap.revision : cfgRevisionRef.current + 1;
				return;
			} catch (e) {
				const msg = String(e?.message ?? e);
				if (!/not-exposed|unavailable/i.test(msg)) {}
			}
			try {
				const cwd = currentCwd();
				const sessionId = currentSessionId();
				const p = await (await fetch("/api/attach-formats/settings", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						cwd,
						sessionId,
						expectedRevision: cfgRevisionRef.current,
						...patch
					})
				})).json();
				if (p?.ok !== true) throw new Error(p?.error?.message ?? "Save failed");
				setCfg(p.config);
				cfgRevisionRef.current = typeof p.revision === "number" ? p.revision : cfgRevisionRef.current + 1;
				const moved = typeof p.secretsMoved === "number" ? p.secretsMoved : 0;
				if (moved > 0) {
					setCfgNote(`Moved ${moved} secret(s) into the dsh credential store (the config file keeps only references; delete one to enter it again)`);
					setTimeout(() => setCfgNote(null), 6e3);
				}
			} catch (e) {
				setCfgError(e instanceof Error ? e.message : String(e));
				refreshCfg();
			} finally {
				setCfgSaving(false);
			}
		}, [refreshCfg]);
		const sizeText = state.sizeBytes >= 1048576 ? `${(state.sizeBytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(state.sizeBytes / 1024)} KB`;
		const fmt = (value) => {
			if (value === null || value === void 0) return "—";
			const date = new Date(value);
			return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
		};
		const ocrProviders = [
			{
				v: "auto",
				l: "Auto (configured providers first)"
			},
			{
				v: "deepseek",
				l: "DeepSeek Vision (zero config, reuses the host Key) ⭐"
			},
			{
				v: "baidu",
				l: "Baidu OCR (free 1000 calls/month)"
			},
			{
				v: "aliyun",
				l: "Aliyun OCR (AppCode)"
			},
			{
				v: "tencent",
				l: "Tencent Cloud OCR"
			},
			{
				v: "azure",
				l: "Azure Document Intelligence"
			},
			{
				v: "volc",
				l: "Volcengine OCR"
			},
			{
				v: "vlm",
				l: "Generic VLM (Qwen-VL / GPT-4o / GLM-4V)"
			},
			{
				v: "tesseract-js",
				l: "Local tesseract.js (offline, ~5MB)"
			},
			{
				v: "off",
				l: "OCR off (page images only)"
			}
		];
		const docProviders = [
			{
				v: "auto",
				l: "Auto (use if a URL is set)"
			},
			{
				v: "custom",
				l: "Custom service"
			},
			{
				v: "paddle",
				l: "PaddleOCR PP-StructureV3"
			},
			{
				v: "mineru",
				l: "MinerU"
			},
			{
				v: "marker",
				l: "Marker"
			},
			{
				v: "docling",
				l: "Docling"
			},
			{
				v: "off",
				l: "External parsing off"
			}
		];
		const ocrHelp = {
			deepseek: "Zero config: automatically reuses the DeepSeek API Key already configured in dsh (.credentials.yaml), tables are converted to GFM; no extra setup, falls back to local on failure",
			baidu: "Baidu AI Cloud → Text Recognition → create an app, enter API Key / Secret Key",
			aliyun: "Aliyun Marketplace → buy an OCR service → enter the AppCode (Authorization: APPCODE xxx)",
			tencent: "Tencent Cloud → Text Recognition → enter SecretId / SecretKey, Region e.g. ap-guangzhou",
			azure: "Azure Portal → Document Intelligence → enter the Endpoint (https://xxx.cognitiveservices.azure.com) and Key",
			volc: "Volcengine → Text Recognition → enter the AppCode",
			vlm: "Any OpenAI-compatible vision API (base e.g. https://api.openai.com/v1, model e.g. gpt-4o)"
		};
		return jsx("div", {
			className: "dshaf-settings",
			children: [
				jsxs("div", {
					className: "dshaf-settings-head",
					children: [jsxs("div", {
						className: "dshaf-settings-title",
						children: [jsx("div", {
							className: "dshaf-settings-name",
							children: "Attachment cache"
						}), jsx("div", {
							className: "dshaf-settings-sub",
							children: state.loading ? "Reading…" : `${state.docs.length} document(s) spilled to cache · ${sizeText} total (auto-cleared after about 7 days without access)`
						})]
					}), jsx("button", {
						type: "button",
						className: "dshaf-settings-btn",
						disabled: state.busy !== null || state.loading,
						onClick: () => void act("/api/attach-formats/cache/clear"),
						children: "Clear all"
					})]
				}, "head"),
				cfg !== null ? jsxs("div", {
					className: "dshaf-settings-field",
					children: [jsx("label", {
						className: "dshaf-settings-label",
						children: "Cache location"
					}), jsx("select", {
						className: "dshaf-settings-select",
						value: cfg.cacheLocation ?? "home",
						onChange: (e) => {
							const v = e.target.value;
							setCfg((c) => ({
								...c,
								cacheLocation: v
							}));
							saveCfg({ cacheLocation: v });
						},
						children: [jsx("option", {
							value: "home",
							children: "User directory (DSH_HOME, default, keeps the workspace clean)"
						}, "home"), jsx("option", {
							value: "workspace",
							children: "Workspace (.dsh-attachments/, the model can read it with relative paths)"
						}, "workspace")]
					})]
				}, "cache-loc") : null,
				state.error !== null ? jsx("div", {
					className: "dshaf-settings-error",
					children: state.error
				}, "error") : null,
				state.docs.length === 0 && !state.loading ? jsx("div", {
					className: "dshaf-settings-empty",
					children: "No documents spilled to cache yet — drop a text file over 80,000 chars or a long PDF and it will show up here."
				}, "empty") : jsx("div", {
					className: "dshaf-settings-list",
					children: state.docs.map((doc) => jsxs("div", {
						className: "dshaf-settings-row",
						children: [jsxs("div", {
							className: "dshaf-settings-rowtext",
							children: [jsx("div", {
								className: "dshaf-settings-rowname",
								children: doc.name
							}), jsx("div", {
								className: "dshaf-settings-rowmeta",
								children: `${doc.id} · ${doc.pageCount > 0 ? `${doc.pageCount} pages` : `${doc.lineCount} lines`} · ${doc.charCount} chars · ${fmt(doc.createdAt)}`
							})]
						}), jsx("button", {
							type: "button",
							className: "dshaf-settings-btn",
							disabled: state.busy !== null,
							onClick: () => void act("/api/attach-formats/cache/delete", { ids: [doc.id] }),
							children: "Delete"
						})]
					}, doc.id))
				}, "list"),
				jsxs("div", {
					className: "dshaf-settings-group",
					children: [jsx("div", {
						className: "dshaf-settings-group-title",
						children: "External services (optional, <50M constraint: lightweight fetch only, no heavy models bundled)"
					}), cfg === null ? jsx("div", {
						className: "dshaf-settings-sub",
						children: "Loading config…"
					}) : jsxs(Fragment, { children: [
						jsxs("div", {
							className: "dshaf-settings-field",
							children: [jsx("label", {
								className: "dshaf-settings-label",
								children: "OCR provider"
							}), jsx("select", {
								className: "dshaf-settings-select",
								value: cfg.ocr?.provider ?? "auto",
								onChange: (e) => {
									const v = e.target.value;
									setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											provider: v
										}
									}));
									saveCfg({ ocr: { provider: v } });
								},
								children: ocrProviders.map((o) => jsx("option", {
									value: o.v,
									children: o.l
								}, o.v))
							})]
						}),
						(cfg.ocr?.provider === "baidu" || cfg.ocr?.provider === "auto") && cfg.ocr?.baidu ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.baidu
								}),
								jsxs("div", {
									className: "dshaf-settings-field",
									children: [jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "Baidu API Key",
										value: cfg.ocr.baidu.apiKey ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												baidu: {
													...c.ocr.baidu,
													apiKey: e.target.value
												}
											}
										}))
									}), jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "Baidu Secret Key",
										type: "password",
										value: cfg.ocr.baidu.secretKey ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												baidu: {
													...c.ocr.baidu,
													secretKey: e.target.value
												}
											}
										}))
									})]
								}),
								jsxs("label", {
									className: "dshaf-settings-check",
									children: [jsx("input", {
										type: "checkbox",
										checked: !!cfg.ocr.baidu.accurate,
										onChange: (e) => {
											const v = e.target.checked;
											setCfg((c) => ({
												...c,
												ocr: {
													...c.ocr,
													baidu: {
														...c.ocr.baidu,
														accurate: v
													}
												}
											}));
											saveCfg({ ocr: { baidu: { accurate: v } } });
										}
									}), jsx("span", { children: "High-precision version (separate free quota)" })]
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { baidu: cfg.ocr.baidu } }),
									children: cfgSaving ? "Saving…" : "Save Baidu config"
								})
							]
						}, "baidu") : null,
						cfg.ocr?.provider === "auto" ? jsxs("label", {
							className: "dshaf-settings-check",
							children: [jsx("input", {
								type: "checkbox",
								checked: cfg.ocr?.deepseekAuto !== false,
								onChange: (e) => {
									const v = e.target.checked;
									setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											deepseekAuto: v
										}
									}));
									saveCfg({ ocr: { deepseekAuto: v } });
								}
							}), jsx("span", { children: "Enable DeepSeek Vision in auto mode (used as soon as a Key is detected, billed by token)" })]
						}, "ds-auto") : null,
						cfg.ocr?.provider === "auto" ? jsxs("label", {
							className: "dshaf-settings-check",
							children: [jsx("input", {
								type: "checkbox",
								checked: cfg.ocr?.crossCloudFallback === true,
								onChange: (e) => {
									const v = e.target.checked;
									setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											crossCloudFallback: v
										}
									}));
									saveCfg({ ocr: { crossCloudFallback: v } });
								}
							}), jsx("span", { children: "Allow forwarding to another cloud OCR after a failure (off by default, avoids duplicate uploads across clouds)" })]
						}, "cross-cloud") : null,
						cfg.ocr?.provider === "deepseek" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.deepseek
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "API Key (leave empty to reuse the host DeepSeek Key)",
									type: "password",
									value: cfg.ocr.deepseek?.key ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											deepseek: {
												...c.ocr.deepseek,
												key: e.target.value
											}
										}
									}))
								}),
								jsxs("div", {
									className: "dshaf-settings-field",
									children: [jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "Base (default https://api.deepseek.com)",
										value: cfg.ocr.deepseek?.base ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												deepseek: {
													...c.ocr.deepseek,
													base: e.target.value
												}
											}
										}))
									}), jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "Model (default deepseek-flash)",
										value: cfg.ocr.deepseek?.model ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												deepseek: {
													...c.ocr.deepseek,
													model: e.target.value
												}
											}
										}))
									})]
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { deepseek: cfg.ocr.deepseek } }),
									children: cfgSaving ? "Saving…" : "Save DeepSeek config"
								})
							]
						}, "deepseek") : null,
						cfg.ocr?.provider === "aliyun" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.aliyun
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "AppCode (Aliyun Marketplace → purchased services → AppCode)",
									value: cfg.ocr.aliyun?.accessKeyId ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											aliyun: {
												...c.ocr.aliyun,
												accessKeyId: e.target.value
											}
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { aliyun: cfg.ocr.aliyun } }),
									children: cfgSaving ? "Saving…" : "Save Aliyun config"
								})
							]
						}, "aliyun") : null,
						cfg.ocr?.provider === "tencent" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.tencent
								}),
								jsxs("div", {
									className: "dshaf-settings-field",
									children: [jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "SecretId",
										value: cfg.ocr.tencent?.secretId ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												tencent: {
													...c.ocr.tencent,
													secretId: e.target.value
												}
											}
										}))
									}), jsx("input", {
										className: "dshaf-settings-input",
										placeholder: "SecretKey",
										type: "password",
										value: cfg.ocr.tencent?.secretKey ?? "",
										onChange: (e) => setCfg((c) => ({
											...c,
											ocr: {
												...c.ocr,
												tencent: {
													...c.ocr.tencent,
													secretKey: e.target.value
												}
											}
										}))
									})]
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "Region (default ap-guangzhou)",
									value: cfg.ocr.tencent?.region ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											tencent: {
												...c.ocr.tencent,
												region: e.target.value
											}
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { tencent: cfg.ocr.tencent } }),
									children: cfgSaving ? "Saving…" : "Save Tencent Cloud config"
								})
							]
						}, "tencent") : null,
						cfg.ocr?.provider === "azure" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.azure
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "Endpoint (https://xxx.cognitiveservices.azure.com)",
									value: cfg.ocr.azure?.endpoint ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											azure: {
												...c.ocr.azure,
												endpoint: e.target.value
											}
										}
									}))
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "API Key",
									type: "password",
									value: cfg.ocr.azure?.apiKey ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											azure: {
												...c.ocr.azure,
												apiKey: e.target.value
											}
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { azure: cfg.ocr.azure } }),
									children: cfgSaving ? "Saving…" : "Save Azure config"
								})
							]
						}, "azure") : null,
						cfg.ocr?.provider === "volc" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.volc
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "AppCode",
									value: cfg.ocr.volc?.accessKey ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											volc: {
												...c.ocr.volc,
												accessKey: e.target.value
											}
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { volc: cfg.ocr.volc } }),
									children: cfgSaving ? "Saving…" : "Save Volcengine config"
								})
							]
						}, "volc") : null,
						cfg.ocr?.provider === "vlm" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: ocrHelp.vlm
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "Base URL (https://api.openai.com/v1)",
									value: cfg.ocr.vlm?.base ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											vlm: {
												...c.ocr.vlm,
												base: e.target.value
											}
										}
									}))
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "Model (e.g. gpt-4o / qwen-vl-max / glm-4v)",
									value: cfg.ocr.vlm?.model ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											vlm: {
												...c.ocr.vlm,
												model: e.target.value
											}
										}
									}))
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "API Key (optional)",
									type: "password",
									value: cfg.ocr.vlm?.key ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										ocr: {
											...c.ocr,
											vlm: {
												...c.ocr.vlm,
												key: e.target.value
											}
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ ocr: { vlm: cfg.ocr.vlm } }),
									children: cfgSaving ? "Saving…" : "Save VLM config"
								})
							]
						}, "vlm") : null,
						jsxs("div", {
							className: "dshaf-settings-field",
							children: [jsx("label", {
								className: "dshaf-settings-label",
								children: "Document parsing service"
							}), jsx("select", {
								className: "dshaf-settings-select",
								value: cfg.docServer?.provider ?? "auto",
								onChange: (e) => {
									const v = e.target.value;
									setCfg((c) => ({
										...c,
										docServer: {
											...c.docServer,
											provider: v
										}
									}));
									saveCfg({ docServer: { provider: v } });
								},
								children: docProviders.map((o) => jsx("option", {
									value: o.v,
									children: o.l
								}, o.v))
							})]
						}),
						cfg.docServer?.provider !== "auto" && cfg.docServer?.provider !== "off" ? jsxs("div", {
							className: "dshaf-settings-subgroup",
							children: [
								jsx("div", {
									className: "dshaf-settings-hint",
									children: "POST {URL}/convert  multipart field file → { ok:true, markdown:\"...\" } (compatible with PaddleOCR/MinerU/Marker/Docling)"
								}),
								jsx("input", {
									className: "dshaf-settings-input",
									placeholder: "Service URL (e.g. http://localhost:8000)",
									value: cfg.docServer?.url ?? "",
									onChange: (e) => setCfg((c) => ({
										...c,
										docServer: {
											...c.docServer,
											url: e.target.value
										}
									}))
								}),
								jsx("button", {
									type: "button",
									className: "dshaf-settings-btn",
									disabled: cfgSaving,
									onClick: () => void saveCfg({ docServer: cfg.docServer }),
									children: cfgSaving ? "Saving…" : "Save parsing service"
								})
							]
						}, "doc") : null,
						cfgError ? jsx("div", {
							className: "dshaf-settings-error",
							children: cfgError
						}) : null,
						cfgNote ? jsx("div", {
							className: "dshaf-settings-note",
							children: cfgNote
						}) : null
					] })]
				}, "suppliers")
			]
		});
	}

//#endregion
//#region src/client/index.js
	window.__ModuleLoader__.load({
		id: "dsh-attachment-formats",
		factory: (require) => {
			var module = { exports: {} };
			var exports = module.exports;
			Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
			initRuntime(require);
			const inject = ["slots", "sessions"];
			function apply(ctx) {
				setActiveCtx(ctx);
				injectStyles();
				activeSession.sessionsService = ctx.sessions;
				ctx.effect(() => {
					const onDropCapture = (event) => {
						const transfer = event.dataTransfer;
						if (transfer === null || transfer === void 0) return;
						if (!transfer.types.includes("Files")) return;
						const files = Array.from(transfer.files ?? []);
						if (files.length === 0) return;
						if (files.every((file) => ["native-image", "unsupported"].includes(classifyFile(file)))) return;
						event.preventDefault();
						event.stopImmediatePropagation();
						window.dispatchEvent(new Event("dragend"));
						intake(files, eventSessionId(event.target) ?? "");
					};
					const onPasteCapture = (event) => {
						const items = event.clipboardData?.items;
						if (items === void 0) return;
						const files = [];
						for (const item of items) {
							if (item.kind !== "file") continue;
							const file = item.getAsFile();
							if (file !== null) files.push(file);
						}
						if (files.length === 0) return;
						if (files.every((file) => ["native-image", "unsupported"].includes(classifyFile(file)))) return;
						event.preventDefault();
						event.stopImmediatePropagation();
						const text = event.clipboardData?.getData("text/plain") ?? "";
						const sessionId = eventSessionId(event.target);
						intake(files, sessionId ?? "");
						if (sessionId !== void 0 && text.trim() !== "") addChips([{
							name: "Clipboard",
							text,
							kind: "text"
						}], sessionId);
					};
					const onKeyDownCapture = (event) => {
						if (event.key !== "Enter" || event.shiftKey) return;
						if (!isComposerInputTarget(event.target)) return;
						if (!mergeChipsIntoDraft(eventSessionId(event.target))) {
							event.preventDefault();
							event.stopImmediatePropagation();
						}
					};
					const onClickCapture = (event) => {
						const target = event.target;
						if (target === null || target === void 0 || typeof target.closest !== "function") return;
						const card = target.closest("[data-composer-card]");
						if (card === null) return;
						const button = target.closest("button");
						if (button === null) return;
						const buttons = card.querySelectorAll("button");
						if (buttons.length === 0 || buttons[buttons.length - 1] !== button) return;
						if (button.querySelector("svg rect") !== null) return;
						const sessionId = eventSessionId(target);
						if (sessionId === void 0) return;
						if (!mergeChipsIntoDraft(sessionId)) {
							event.preventDefault();
							event.stopImmediatePropagation();
						}
					};
					document.addEventListener("drop", onDropCapture, true);
					document.addEventListener("paste", onPasteCapture, true);
					document.addEventListener("keydown", onKeyDownCapture, true);
					document.addEventListener("click", onClickCapture, true);
					return () => {
						disposeIntakes();
						setActiveCtx(null);
						activeSession.sessionsService = void 0;
						document.removeEventListener("drop", onDropCapture, true);
						document.removeEventListener("paste", onPasteCapture, true);
						document.removeEventListener("keydown", onKeyDownCapture, true);
						document.removeEventListener("click", onClickCapture, true);
					};
				}, "dsh-attachment-formats: drop/paste/send interception");
				ctx.slots.inject("conversation.input.left", () => ctx.slots.register({
					name: "conversation.input.left",
					id: "attach-formats",
					order: 20,
					inject: (sessionId) => ({ sessionId })
				}, AttachButton));
				ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
					name: "conversation.input.dock",
					id: "attach-formats",
					order: 60,
					inject: (sessionId) => ({ sessionId })
				}, AttachDock));
				ctx.slots.inject("settings.plugins.tab", () => ctx.slots.register({
					name: "settings.plugins.tab",
					id: "attach-cache",
					order: 50,
					label: "Attachment cache"
				}, CacheSettings));
			}
			exports.apply = apply;
			exports.inject = inject;
			exports.__components = {
				AttachButton,
				AttachDock,
				ChipPill,
				CacheSettings
			};
			exports.__officialFaces = {
				attachFilesOfficially,
				mergeDraftBlocksOfficially
			};
			return module.exports;
		}
	});

//#endregion
})();