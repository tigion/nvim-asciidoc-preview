const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const api = require("../controllers/api.js");
const { page } = require("../controllers/index.js");
const data = require("../data.js");

const filepath = path.resolve(__dirname, "fixture.adoc");

test.beforeEach(() => {
  data.config.live = true;
  data.preview.filepath = "";
  data.preview.revision = 0;
  data.clients.length = 0;
});

function update(preview) {
  let status;
  api.setPreview(
    { body: { preview: { filepath, position: -1, ...preview } } },
    {
      status(code) {
        status = code;
      },
      end() {},
    },
  );
  return status;
}

async function render() {
  let html;
  await page({}, { send: (body) => (html = body) });
  return html;
}

test("refreshes the same path and position from the buffer, including an empty buffer", async () => {
  const events = [];
  data.clients.push({ response: { write: (event) => events.push(event) } });
  assert.equal(update({ content: "Unsaved preview" }), 201);
  assert.ok((await render()).includes("Unsaved preview"));
  assert.equal(update({ content: "" }), 204);
  const empty = await render();
  assert.ok(!empty.includes("Unsaved preview") && !empty.includes("Saved text"));
  assert.equal(update({}), 204);
  const saved = await render();
  assert.ok(saved.includes("Saved text"));
  assert.deepEqual(events, Array(3).fill("data: -1\n\n"));
});

test("accepts a new named document only with valid buffer text", async () => {
  const newFile = path.resolve(__dirname, "new file.adoc");
  assert.equal(update({ filepath: newFile }), 400);
  assert.equal(update({ filepath: newFile, content: 12 }), 400);
  assert.equal(update({ filepath: "notes.txt", content: "text" }), 400);
  const content = "New draft\n\ninclude::fixture.adoc[]";
  assert.equal(update({ filepath: newFile, content }), 201);
  const html = await render();
  assert.ok(html.includes("New draft") && html.includes("Saved text"));
});

test("rejects buffer text unless live preview was enabled at startup", () => {
  data.config.live = false;
  assert.equal(update({ content: "Unsaved" }), 400);
  assert.equal(update({}), 201);
});

test("catches up on edits made while the page was reloading", async () => {
  update({ content: "First" });
  const html = await render();
  assert.ok(html.includes('data-revision="1"'));
  update({ content: "Second" });
  function subscribe(revision) {
    const events = [];
    api.subscribe(
      { query: { revision }, on() {} },
      { writeHead() {}, write: (event) => events.push(event) },
    );
    return events;
  }
  assert.ok(subscribe("1").includes("data: -1\n\n"));
  assert.ok(!subscribe("2").includes("data: -1\n\n"));
});
