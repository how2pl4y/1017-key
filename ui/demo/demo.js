const select = document.querySelector("select");
window.fetch = async (path, { signal }) => {
  let state = select.value;
  if (state === "离线") throw new Error("offline");
  if (state === "超时") throw new DOMException("timeout", "TimeoutError");
  if (state === "慢网络") await new Promise((r) => setTimeout(r, 2000));
  signal.throwIfAborted();
  const fail = (status, code = "unavailable") =>
    Response.json({ ok: false, error: { code, message: "演示" } }, { status });
  if (Number(state))
    return fail(
      Number(state),
      state === "401" ? "unauthenticated" : "unavailable",
    );
  if (path.includes("logout"))
    return fail(503, state === "撤销未确认" ? "revoke_unknown" : "unavailable");
  const name = state === "长用户名" ? "测试用户".repeat(25) : "林小橙";
  return Response.json({
    ok: true,
    data: {
      user: {
        id: "demo",
        appId: location.hostname.split(".")[0],
        displayName: name,
        username: "demo",
        avatar: state === "头像失败" ? location.origin + "/missing" : null,
        role: "成员",
        permissions: [],
        sessionExpiresAt: Math.floor(Date.now() / 1000) + 3600,
      },
      csrfToken: "a".repeat(43),
    },
  });
};
await import("../src/1017k-ui.js");
select.onchange = () => document.querySelector("key1017-account").refresh();
document.addEventListener("click", (e) => {
  if (e.composedPath().some((n) => n.tagName === "A")) e.preventDefault();
});
