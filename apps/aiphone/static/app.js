(() => {
  "use strict";

  const tokenKey = "aiphone.pairingToken";
  const textLimit = 4000;
  const tokenInput = document.getElementById("token");
  const draft = document.getElementById("draft");
  const draftLength = document.getElementById("draft-length");
  const format = document.getElementById("format");
  const append = document.getElementById("append");
  const replace = document.getElementById("replace");
  const deleteSentence = document.getElementById("delete");
  const enter = document.getElementById("enter");
  const connectionStatus = document.getElementById("connection-status");
  const retry = document.getElementById("retry");
  const sendStatus = document.getElementById("send-status");
  const previewPanel = document.getElementById("preview-panel");
  const previewText = document.getElementById("preview-text");

  let token = "";
  let mode = null;
  let lastText = null;
  let sending = false;
  let draftCanSend = false;

  try {
    tokenInput.value = sessionStorage.getItem(tokenKey) || "";
  } catch {
    // The controller also works with session storage disabled.
  }

  function updateActions() {
    const unavailable = sending || !token;
    append.disabled = unavailable || !draftCanSend;
    replace.disabled = unavailable || !draftCanSend;
    deleteSentence.disabled = unavailable;
    enter.disabled = unavailable;
    tokenInput.readOnly = sending;
  }

  function updateDraft() {
    const length = [...draft.value].length;
    const tooLong = length > textLimit;
    draftCanSend = length > 0 && !tooLong;
    draftLength.textContent = tooLong ? "已超过 4000 字符" : length + " / " + textLimit;
    draft.setAttribute("aria-invalid", String(tooLong));
    updateActions();
  }

  function showPreview(result) {
    const hasPreview = typeof result.preview === "string";
    previewText.textContent = hasPreview ? result.preview : "";
    previewPanel.hidden = !hasPreview;
  }

  function showSendStatus(message, state = "") {
    sendStatus.textContent = message;
    sendStatus.dataset.state = state;
  }

  function updateToken() {
    const value = tokenInput.value.trim();
    if (token !== value) {
      token = value;
      lastText = null;
      showPreview({});
      showSendStatus("");
      try {
        if (token) {
          sessionStorage.setItem(tokenKey, token);
        } else {
          sessionStorage.removeItem(tokenKey);
        }
      } catch {
        // Keep using the token in memory for this page.
      }
    }
    updateActions();
  }

  async function request(path, options) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(path, {
        ...options,
        cache: "no-store",
        mode: "same-origin",
        redirect: "error",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!result || !Number.isInteger(result.errno) || (!response.ok && result.errno === 0)) {
        throw new Error("Invalid response");
      }
      return result;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function checkConnection() {
    retry.hidden = true;
    connectionStatus.textContent = "正在连接…";
    connectionStatus.dataset.state = "pending";
    try {
      const result = await request("/text/check");
      if (result.errno === 0 && result.data === "config ok" &&
          (result.mode === "preview" || result.mode === "desktop")) {
        mode = result.mode;
        connectionStatus.textContent = mode === "preview" ? "预览模式" : "桌面模式";
        connectionStatus.dataset.state = "ready";
        return;
      }
      connectionStatus.textContent = result.errmsg || "无法确认服务状态";
    } catch (error) {
      connectionStatus.textContent = error.name === "AbortError" ? "连接超时" : "无法连接服务";
    }
    mode = null;
    connectionStatus.dataset.state = "error";
    retry.hidden = false;
  }

  async function send(payload) {
    if (sending || !token) return;

    sending = true;
    updateActions();
    showSendStatus("正在发送…");
    try {
      const result = await request("/text/input", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(payload),
      });
      if (result.errno !== 0) {
        showSendStatus(result.errmsg || "发送失败。", "error");
        return;
      }
      if (result.data !== "done" && result.data !== "open ok") {
        throw new Error("Invalid confirmation");
      }

      if (typeof payload.text === "string") {
        if (result.data === "done") lastText = payload.text;
        if (draft.value === payload.text) {
          draft.value = "";
          updateDraft();
        }
      }
      showPreview(result);
      if (result.data === "open ok") {
        showSendStatus(mode === "preview" ? "已识别快捷指令。" : "已处理快捷指令。", "success");
      } else {
        showSendStatus(typeof result.preview === "string" ? "预览已更新。" : "操作成功。", "success");
      }
    } catch (error) {
      const reason = error.name === "AbortError" ? "请求超时" : "未收到有效回复";
      showSendStatus(reason + "，无法确认操作是否执行。", "error");
    } finally {
      sending = false;
      updateActions();
    }
  }

  function sendDraft(action) {
    if (!draftCanSend) return;

    const payload = { text: draft.value };
    if (action === "replace") {
      payload.action = "replace";
      if (lastText !== null) payload.origin = lastText;
    }
    if (format.value === "markdown") payload.wrapper = "**";
    send(payload);
  }

  tokenInput.addEventListener("input", updateToken);
  draft.addEventListener("input", updateDraft);
  retry.addEventListener("click", checkConnection);
  append.addEventListener("click", () => sendDraft("append"));
  replace.addEventListener("click", () => sendDraft("replace"));
  deleteSentence.addEventListener("click", () => send({ doDelete: 1 }));
  enter.addEventListener("click", () => send({ doEnter: 1 }));

  updateToken();
  updateDraft();
  checkConnection();
})();
