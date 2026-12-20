import app from "../../examples/app.js";
export default {
  fetch(r, env) {
    const request = new Request(r);
    request.headers.set("host", new URL(r.url).host);
    request.headers.set("sec-fetch-mode", r.headers.get("x-local-mode"));
    return app.fetch(request, env);
  },
};
