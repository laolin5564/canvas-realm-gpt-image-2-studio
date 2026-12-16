import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import test, { after, before } from "node:test";
import { apiV1GenerationSchema, createGenerationTaskSchema } from "../lib/validation";

const workspace = mkdtempSync(path.join(tmpdir(), "image-render-defaults-"));
process.env.DATABASE_URL = path.join(workspace, "app.db");
process.env.IMAGE_STORAGE_DIR = workspace;
process.env.SUB2API_API_KEY = "";
process.env.SUB2API_HOST_HEADER = "";
process.env.IMAGE_EDIT_INPUT_FIDELITY = "high";

const sunburst = "gpt-image-2.6-sunburst";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const requests: Request[] = [];
const server = http.createServer(async (req, res) => {
  requests.push(new Request(`http://localhost${req.url}`, {
    method: req.method,
    headers: { "content-type": req.headers["content-type"] ?? "" },
    body: new Uint8Array(await buffer(req)),
  }));
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ data: [{ b64_json: png }] }));
});

let db: typeof import("../lib/db");
let callImageModel: typeof import("../lib/image-provider").callImageModel;
let baseUrl: string;

before(async () => {
  db = await import("../lib/db");
  ({ callImageModel } = await import("../lib/image-provider"));
  writeFileSync(path.join(workspace, "reference.png"), Buffer.from(png, "base64"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
  db.setAppSetting("image_provider", "sub2api");
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.getDb().close();
  rmSync(workspace, { force: true, recursive: true });
});

async function render(input: import("../lib/db").CreateTaskInput, model = sunburst) {
  db.saveImageProviderChannels([{ id: "local", name: "测试", enabled: true, priority: 1, baseUrl, model, apiKey: "fixture" }]);
  const task = db.createGenerationTask(input);
  requests.length = 0;
  await callImageModel(task, input.sourceImageId ? ["reference.png"] : []);
  assert.equal(requests.length, 1);
  const [request] = requests;
  const edit = input.mode === "image_to_image";
  assert.equal(new URL(request.url).pathname, edit ? "/v1/images/edits" : "/v1/images/generations");
  assert.match(request.headers.get("content-type") ?? "", edit ? /^multipart\/form-data/ : /^application\/json/);
  const fields: Record<string, unknown> = edit ? Object.fromEntries(await request.formData()) : await request.json();
  assert.equal(fields.model, model);
  return { task, fields };
}

test("工作台省略画质时，文生图 JSON 与带文件的编辑表单均发送 max 和 high", async () => {
  for (const mode of ["text_to_image", "image_to_image"]) {
    const body = createGenerationTaskSchema.parse({
      mode, prompt: "测试图片", sourceImageId: mode === "image_to_image" ? "reference" : null,
    });
    const { task, fields } = await render({ ...body, userId: null });
    assert.equal(task.quality, "max");
    assert.equal(fields.quality, "max");
    assert.equal(fields.complexity, "high");
    assert.ok(!("input_fidelity" in fields));
    if (mode === "image_to_image") {
      assert.ok(fields.image instanceof File);
      assert.equal(Buffer.from(await fields.image.arrayBuffer()).toString("base64"), png);
    }
  }
});

test("工作台手动选择低画质时保留 high 推理复杂度", async () => {
  const body = createGenerationTaskSchema.parse({ mode: "text_to_image", prompt: "测试图片", quality: "low" });
  const { fields } = await render({ ...body, userId: null });
  assert.equal(fields.quality, "low");
  assert.equal(fields.complexity, "high");
});

test("旧模型和开放 API 仍默认使用 high 画质且不发送 complexity", async () => {
  const body = createGenerationTaskSchema.parse({ mode: "text_to_image", prompt: "测试图片" });
  const legacy = await render({ ...body, userId: null }, "gpt-image-2");
  const api = apiV1GenerationSchema.parse({ prompt: body.prompt });
  const external = await render({ ...body, userId: null, source: "api", quality: api.quality });
  for (const { fields } of [legacy, external]) {
    assert.equal(fields.quality, "high");
    assert.ok(!("complexity" in fields));
  }
});
