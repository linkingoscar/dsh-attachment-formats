// 设置页：附件缓存管理 + 外部服务（OCR/文档解析供应商）配置。
import { useState, useEffect, useCallback, useRef, jsx, jsxs, Fragment } from "../runtime.js";
import { currentCwd, currentSessionId, activeCtx } from "../session-state.js";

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

// ---- cache + supplier settings page（设置页：缓存 + 外部 API 供应商）----
function CacheSettings() {
	const [state, setState] = useState({ loading: true, docs: [], sizeBytes: 0, error: null, busy: null });
	const [cfg, setCfg] = useState(null);
	const [cfgSaving, setCfgSaving] = useState(false);
	const [cfgError, setCfgError] = useState(null);
	const [cfgNote, setCfgNote] = useState(null);
	const cfgRevisionRef = useRef(0);
	const refresh = useCallback(async () => {
		setState((current) => ({ ...current, loading: true, error: null }));
		try {
			const cwd = currentCwd();
			const sessionId = currentSessionId();
			const params = new URLSearchParams();
			if (cwd !== undefined) params.set("cwd", cwd);
			if (sessionId !== undefined) params.set("sessionId", sessionId);
			const query = params.toString();
			const url = `/api/attach-formats/cache${query === "" ? "" : `?${query}`}`;
			const response = await fetch(url);
			const payload = await response.json();
			if (payload?.ok !== true) throw new Error(payload?.error?.message ?? "Failed to read the cache");
			setState({ loading: false, docs: payload.docs ?? [], sizeBytes: payload.sizeBytes ?? 0, error: null, busy: null });
		} catch (error) {
			setState({ loading: false, docs: [], sizeBytes: 0, error: error instanceof Error ? error.message : String(error), busy: null });
		}
	}, []);
	const refreshCfg = useCallback(async () => {
		// 优先官方缝 ctx.settingsScope（rc.7+ 可暴露），失败回退自建 /api/attach-formats/settings
		const scope = officialScope();
		if (scope) {
			try {
				const snap = typeof scope.getSnapshot === "function" ? scope.getSnapshot() : scope;
				// status 为 unavailable 时说明未暴露，回退
				if (snap && snap.status === "unavailable") throw new Error("not-exposed");
				const value = snap?.value ?? snap?.user ?? snap;
				if (value && typeof value === "object" && (value.engine !== undefined || value.ocr !== undefined)) {
					setCfg(value);
					cfgRevisionRef.current = typeof snap.revision === "number" ? snap.revision : 0;
					return;
				}
			} catch {}
		}
		try {
			const cwd = currentCwd();
			const sessionId = currentSessionId();
			const params = new URLSearchParams();
			if (cwd !== undefined) params.set("cwd", cwd);
			if (sessionId !== undefined) params.set("sessionId", sessionId);
			const url = `/api/attach-formats/settings${params.toString() ? `?${params}` : ""}`;
			const r = await fetch(url);
			const p = await r.json();
			if (p?.ok === true && p.config) {
				setCfg(p.config);
				cfgRevisionRef.current = typeof p.revision === "number" ? p.revision : 0;
			}
		} catch {}
	}, []);
	useEffect(() => {
		void refresh();
		void refreshCfg();
	}, [refresh, refreshCfg]);
	const act = useCallback(async (path, body = {}) => {
		setState((current) => ({ ...current, busy: path }));
		try {
			const response = await fetch(path, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ cwd: currentCwd(), sessionId: currentSessionId(), ...body })
			});
			const payload = await response.json();
			if (payload?.ok !== true) throw new Error(payload?.error?.message ?? "Operation failed");
		} catch (error) {
			setState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
		} finally {
			await refresh();
		}
	}, [refresh]);
	const saveCfg = useCallback(async (patch) => {
		setCfgSaving(true);
		setCfgError(null);
		// 优先官方缝
		const scope = officialScope();
		if (scope) {
			try {
				// 尝试按官方 scope 写入（字段级 set 或批量 mutate/update）
				if (typeof scope.update === "function") {
					await scope.update(patch, cfgRevisionRef.current);
				} else if (typeof scope.mutate === "function") {
					const ops = [];
					for (const [k, v] of Object.entries(patch)) ops.push({ op: "replace", path: k, value: v });
					await scope.mutate(ops, cfgRevisionRef.current);
				} else if (typeof scope.set === "function") {
					for (const [k, v] of Object.entries(patch)) {
						if (v !== null && typeof v === "object" && !Array.isArray(v)) {
							for (const [sk, sv] of Object.entries(v)) await scope.set(`${k}.${sk}`, sv);
						} else await scope.set(k, v);
					}
				} else throw new Error("no official write");
				const snap = typeof scope.getSnapshot === "function" ? scope.getSnapshot() : null;
				if (snap?.value) setCfg(snap.value);
				else setCfg((c) => ({ ...c, ...patch }));
				cfgRevisionRef.current = typeof snap?.revision === "number" ? snap.revision : cfgRevisionRef.current + 1;
				return;
			} catch (e) {
				const msg = String(e?.message ?? e);
				// 暴露失败等回退自建 route
				if (!/not-exposed|unavailable/i.test(msg)) {
					// 非暴露问题也回退，避免卡死
				}
			}
		}
		try {
			const cwd = currentCwd();
			const sessionId = currentSessionId();
			const r = await fetch("/api/attach-formats/settings", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ cwd, sessionId, expectedRevision: cfgRevisionRef.current, ...patch })
			});
			const p = await r.json();
			if (p?.ok !== true) throw new Error(p?.error?.message ?? "Save failed");
			setCfg(p.config);
			cfgRevisionRef.current = typeof p.revision === "number" ? p.revision : cfgRevisionRef.current + 1;
			const moved = typeof p.secretsMoved === "number" ? p.secretsMoved : 0;
			if (moved > 0) {
				setCfgNote(`Moved ${moved} secret(s) into the dsh credential store (the config file keeps only references; delete one to enter it again)`);
				setTimeout(() => setCfgNote(null), 6000);
			}
		} catch (e) {
			setCfgError(e instanceof Error ? e.message : String(e));
			void refreshCfg(); // 冲突/失败后拉取最新，避免本地 revision 卡死
		} finally {
			setCfgSaving(false);
		}
	}, [refreshCfg]);
	const sizeText = state.sizeBytes >= 1024 * 1024
		? `${(state.sizeBytes / 1024 / 1024).toFixed(1)} MB`
		: `${Math.round(state.sizeBytes / 1024)} KB`;
	const fmt = (value) => {
		if (value === null || value === undefined) return "—";
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
	};
	const ocrProviders = [
		{ v: "auto", l: "Auto (configured providers first)" },
		{ v: "deepseek", l: "DeepSeek Vision (zero config, reuses the host Key) ⭐" },
		{ v: "baidu", l: "Baidu OCR (free 1000 calls/month)" },
		{ v: "aliyun", l: "Aliyun OCR (AppCode)" },
		{ v: "tencent", l: "Tencent Cloud OCR" },
		{ v: "azure", l: "Azure Document Intelligence" },
		{ v: "volc", l: "Volcengine OCR" },
		{ v: "vlm", l: "Generic VLM (Qwen-VL / GPT-4o / GLM-4V)" },
		{ v: "tesseract-js", l: "Local tesseract.js (offline, ~5MB)" },
		{ v: "off", l: "OCR off (page images only)" }
	];
	const docProviders = [
		{ v: "auto", l: "Auto (use if a URL is set)" },
		{ v: "custom", l: "Custom service" },
		{ v: "paddle", l: "PaddleOCR PP-StructureV3" },
		{ v: "mineru", l: "MinerU" },
		{ v: "marker", l: "Marker" },
		{ v: "docling", l: "Docling" },
		{ v: "off", l: "External parsing off" }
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
			// 附件缓存
			jsxs("div", {
				className: "dshaf-settings-head",
				children: [
					jsxs("div", {
						className: "dshaf-settings-title",
						children: [
							jsx("div", { className: "dshaf-settings-name", children: "Attachment cache" }),
							jsx("div", {
								className: "dshaf-settings-sub",
								children: state.loading
									? "Reading…"
									: `${state.docs.length} document(s) spilled to cache · ${sizeText} total (auto-cleared after about 7 days without access)`
							})
						]
					}),
					jsx("button", {
						type: "button",
						className: "dshaf-settings-btn",
						disabled: state.busy !== null || state.loading,
						onClick: () => void act("/api/attach-formats/cache/clear"),
						children: "Clear all"
					})
				]
			}, "head"),
			(cfg !== null) ? jsxs("div", {
				className: "dshaf-settings-field",
				children: [
					jsx("label", { className: "dshaf-settings-label", children: "Cache location" }),
					jsx("select", {
						className: "dshaf-settings-select",
						value: cfg.cacheLocation ?? "home",
						onChange: (e) => {
							const v = e.target.value;
							setCfg((c) => ({ ...c, cacheLocation: v }));
							void saveCfg({ cacheLocation: v });
						},
						children: [
							jsx("option", { value: "home", children: "User directory (DSH_HOME, default, keeps the workspace clean)" }, "home"),
							jsx("option", { value: "workspace", children: "Workspace (.dsh-attachments/, the model can read it with relative paths)" }, "workspace")
						]
					})
				]
			}, "cache-loc") : null,
			state.error !== null
				? jsx("div", { className: "dshaf-settings-error", children: state.error }, "error")
				: null,
			state.docs.length === 0 && !state.loading
				? jsx("div", { className: "dshaf-settings-empty", children: "No documents spilled to cache yet — drop a text file over 80,000 chars or a long PDF and it will show up here." }, "empty")
				: jsx("div", {
					className: "dshaf-settings-list",
					children: state.docs.map((doc) => jsxs("div", {
						className: "dshaf-settings-row",
						children: [
							jsxs("div", {
								className: "dshaf-settings-rowtext",
								children: [
									jsx("div", { className: "dshaf-settings-rowname", children: doc.name }),
									jsx("div", {
										className: "dshaf-settings-rowmeta",
										children: `${doc.id} · ${doc.pageCount > 0 ? `${doc.pageCount} pages` : `${doc.lineCount} lines`} · ${doc.charCount} chars · ${fmt(doc.createdAt)}`
									})
								]
							}),
							jsx("button", {
								type: "button",
								className: "dshaf-settings-btn",
								disabled: state.busy !== null,
								onClick: () => void act("/api/attach-formats/cache/delete", { ids: [doc.id] }),
								children: "Delete"
							})
						]
					}, doc.id))
				}, "list"),
			// 外部服务配置
			jsxs("div", {
				className: "dshaf-settings-group",
				children: [
					jsx("div", { className: "dshaf-settings-group-title", children: "External services (optional, <50M constraint: lightweight fetch only, no heavy models bundled)" }),
					cfg === null
						? jsx("div", { className: "dshaf-settings-sub", children: "Loading config…" })
						: jsxs(Fragment, {
							children: [
								// OCR 供应商
								jsxs("div", {
									className: "dshaf-settings-field",
									children: [
										jsx("label", { className: "dshaf-settings-label", children: "OCR provider" }),
										jsx("select", {
											className: "dshaf-settings-select",
											value: cfg.ocr?.provider ?? "auto",
											onChange: (e) => {
												const v = e.target.value;
												setCfg((c) => ({ ...c, ocr: { ...c.ocr, provider: v } }));
												void saveCfg({ ocr: { provider: v } });
											},
											children: ocrProviders.map(o => jsx("option", { value: o.v, children: o.l }, o.v))
										})
									]
								}),
								(cfg.ocr?.provider === "baidu" || cfg.ocr?.provider === "auto") && cfg.ocr?.baidu
									? jsxs("div", {
										className: "dshaf-settings-subgroup",
										children: [
											jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.baidu }),
											jsxs("div", {
												className: "dshaf-settings-field",
												children: [
													jsx("input", {
														className: "dshaf-settings-input",
														placeholder: "Baidu API Key",
														value: cfg.ocr.baidu.apiKey ?? "",
														onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, baidu: { ...c.ocr.baidu, apiKey: e.target.value } } }))
													}),
													jsx("input", {
														className: "dshaf-settings-input",
														placeholder: "Baidu Secret Key",
														type: "password",
														value: cfg.ocr.baidu.secretKey ?? "",
														onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, baidu: { ...c.ocr.baidu, secretKey: e.target.value } } }))
													})
												]
											}),
											jsxs("label", {
												className: "dshaf-settings-check",
												children: [
													jsx("input", {
														type: "checkbox",
														checked: !!cfg.ocr.baidu.accurate,
														onChange: (e) => {
															const v = e.target.checked;
															setCfg((c) => ({ ...c, ocr: { ...c.ocr, baidu: { ...c.ocr.baidu, accurate: v } } }));
															void saveCfg({ ocr: { baidu: { accurate: v } } });
														}
													}),
													jsx("span", { children: "High-precision version (separate free quota)" })
												]
											}),
											jsx("button", {
												type: "button",
												className: "dshaf-settings-btn",
												disabled: cfgSaving,
												onClick: () => void saveCfg({ ocr: { baidu: cfg.ocr.baidu } }),
												children: cfgSaving ? "Saving…" : "Save Baidu config"
											})
										]
									}, "baidu")
									: null,
								(cfg.ocr?.provider === "auto") ? jsxs("label", {
									className: "dshaf-settings-check",
									children: [
										jsx("input", {
											type: "checkbox",
											checked: cfg.ocr?.deepseekAuto !== false,
											onChange: (e) => {
												const v = e.target.checked;
												setCfg((c) => ({ ...c, ocr: { ...c.ocr, deepseekAuto: v } }));
												void saveCfg({ ocr: { deepseekAuto: v } });
											}
										}),
										jsx("span", { children: "Enable DeepSeek Vision in auto mode (used as soon as a Key is detected, billed by token)" })
									]
								}, "ds-auto") : null,
								(cfg.ocr?.provider === "auto") ? jsxs("label", {
									className: "dshaf-settings-check",
									children: [
										jsx("input", {
											type: "checkbox",
											checked: cfg.ocr?.crossCloudFallback === true,
											onChange: (e) => {
												const v = e.target.checked;
												setCfg((c) => ({ ...c, ocr: { ...c.ocr, crossCloudFallback: v } }));
												void saveCfg({ ocr: { crossCloudFallback: v } });
											}
										}),
										jsx("span", { children: "Allow forwarding to another cloud OCR after a failure (off by default, avoids duplicate uploads across clouds)" })
									]
								}, "cross-cloud") : null,
								(cfg.ocr?.provider === "deepseek") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.deepseek }),
										jsx("input", {
											className: "dshaf-settings-input",
											placeholder: "API Key (leave empty to reuse the host DeepSeek Key)",
											type: "password",
											value: cfg.ocr.deepseek?.key ?? "",
											onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, deepseek: { ...c.ocr.deepseek, key: e.target.value } } }))
										}),
										jsxs("div", {
											className: "dshaf-settings-field",
											children: [
												jsx("input", { className: "dshaf-settings-input", placeholder: "Base (default https://api.deepseek.com)", value: cfg.ocr.deepseek?.base ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, deepseek: { ...c.ocr.deepseek, base: e.target.value } } })) }),
												jsx("input", { className: "dshaf-settings-input", placeholder: "Model (default deepseek-flash)", value: cfg.ocr.deepseek?.model ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, deepseek: { ...c.ocr.deepseek, model: e.target.value } } })) })
											]
										}),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ ocr: { deepseek: cfg.ocr.deepseek } }), children: cfgSaving ? "Saving…" : "Save DeepSeek config" })
									]
								}, "deepseek") : null,
								(cfg.ocr?.provider === "aliyun") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.aliyun }),
										jsx("input", {
											className: "dshaf-settings-input",
											placeholder: "AppCode (Aliyun Marketplace → purchased services → AppCode)",
											value: cfg.ocr.aliyun?.accessKeyId ?? "",
											onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, aliyun: { ...c.ocr.aliyun, accessKeyId: e.target.value } } }))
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
								(cfg.ocr?.provider === "tencent") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.tencent }),
										jsxs("div", {
											className: "dshaf-settings-field",
											children: [
												jsx("input", { className: "dshaf-settings-input", placeholder: "SecretId", value: cfg.ocr.tencent?.secretId ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, tencent: { ...c.ocr.tencent, secretId: e.target.value } } })) }),
												jsx("input", { className: "dshaf-settings-input", placeholder: "SecretKey", type: "password", value: cfg.ocr.tencent?.secretKey ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, tencent: { ...c.ocr.tencent, secretKey: e.target.value } } })) })
											]
										}),
										jsx("input", { className: "dshaf-settings-input", placeholder: "Region (default ap-guangzhou)", value: cfg.ocr.tencent?.region ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, tencent: { ...c.ocr.tencent, region: e.target.value } } })) }),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ ocr: { tencent: cfg.ocr.tencent } }), children: cfgSaving ? "Saving…" : "Save Tencent Cloud config" })
									]
								}, "tencent") : null,
								(cfg.ocr?.provider === "azure") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.azure }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "Endpoint (https://xxx.cognitiveservices.azure.com)", value: cfg.ocr.azure?.endpoint ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, azure: { ...c.ocr.azure, endpoint: e.target.value } } })) }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "API Key", type: "password", value: cfg.ocr.azure?.apiKey ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, azure: { ...c.ocr.azure, apiKey: e.target.value } } })) }),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ ocr: { azure: cfg.ocr.azure } }), children: cfgSaving ? "Saving…" : "Save Azure config" })
									]
								}, "azure") : null,
								(cfg.ocr?.provider === "volc") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.volc }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "AppCode", value: cfg.ocr.volc?.accessKey ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, volc: { ...c.ocr.volc, accessKey: e.target.value } } })) }),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ ocr: { volc: cfg.ocr.volc } }), children: cfgSaving ? "Saving…" : "Save Volcengine config" })
									]
								}, "volc") : null,
								(cfg.ocr?.provider === "vlm") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: ocrHelp.vlm }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "Base URL (https://api.openai.com/v1)", value: cfg.ocr.vlm?.base ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, vlm: { ...c.ocr.vlm, base: e.target.value } } })) }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "Model (e.g. gpt-4o / qwen-vl-max / glm-4v)", value: cfg.ocr.vlm?.model ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, vlm: { ...c.ocr.vlm, model: e.target.value } } })) }),
										jsx("input", { className: "dshaf-settings-input", placeholder: "API Key (optional)", type: "password", value: cfg.ocr.vlm?.key ?? "", onChange: (e) => setCfg((c) => ({ ...c, ocr: { ...c.ocr, vlm: { ...c.ocr.vlm, key: e.target.value } } })) }),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ ocr: { vlm: cfg.ocr.vlm } }), children: cfgSaving ? "Saving…" : "Save VLM config" })
									]
								}, "vlm") : null,
								// 文档解析服务
								jsxs("div", {
									className: "dshaf-settings-field",
									children: [
										jsx("label", { className: "dshaf-settings-label", children: "Document parsing service" }),
										jsx("select", {
											className: "dshaf-settings-select",
											value: cfg.docServer?.provider ?? "auto",
											onChange: (e) => {
												const v = e.target.value;
												setCfg((c) => ({ ...c, docServer: { ...c.docServer, provider: v } }));
												void saveCfg({ docServer: { provider: v } });
											},
											children: docProviders.map(o => jsx("option", { value: o.v, children: o.l }, o.v))
										})
									]
								}),
								(cfg.docServer?.provider !== "auto" && cfg.docServer?.provider !== "off") ? jsxs("div", {
									className: "dshaf-settings-subgroup",
									children: [
										jsx("div", { className: "dshaf-settings-hint", children: "POST {URL}/convert  multipart field file → { ok:true, markdown:\"...\" } (compatible with PaddleOCR/MinerU/Marker/Docling)" }),
										jsx("input", {
											className: "dshaf-settings-input",
											placeholder: "Service URL (e.g. http://localhost:8000)",
											value: cfg.docServer?.url ?? "",
											onChange: (e) => setCfg((c) => ({ ...c, docServer: { ...c.docServer, url: e.target.value } }))
										}),
										jsx("button", { type: "button", className: "dshaf-settings-btn", disabled: cfgSaving, onClick: () => void saveCfg({ docServer: cfg.docServer }), children: cfgSaving ? "Saving…" : "Save parsing service" })
									]
								}, "doc") : null,
								cfgError ? jsx("div", { className: "dshaf-settings-error", children: cfgError }) : null,
							cfgNote ? jsx("div", { className: "dshaf-settings-note", children: cfgNote }) : null
							]
						})
				]
			}, "suppliers")
		]
	});
}


export { CacheSettings };
