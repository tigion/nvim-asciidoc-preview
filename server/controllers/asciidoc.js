// controller/asciidoc.js

// load required modules
const fs = require("fs");
const path = require("path");
const asciidoctor = require("asciidoctor");
const kroki = require("asciidoctor-kroki");

// Collect .asciidoctorconfig content by walking up from the file's directory.
// Configs are collected root-first so that closer configs override parent ones
// (Asciidoctor's last-attribute-wins behavior).
function loadAsciidoctorConfigHeaders(file) {
  const configs = [];
  let dir = path.dirname(path.resolve(file));
  const root = path.parse(dir).root;

  while (dir !== root) {
    for (const name of [".asciidoctorconfig", ".asciidoctorconfig.adoc"]) {
      const configPath = path.join(dir, name);
      if (!fs.existsSync(configPath)) continue;

      const content = fs.readFileSync(configPath, "utf-8");
      configs.push(`:asciidoctorconfigdir: ${dir}\n${content}`);
    }
    dir = path.dirname(dir);
  }

  return configs.reverse().join("\n");
}

// convert with Asciidoctor.js
async function convertWithAsciidoctorJs(
  file,
  useAsciidoctorConfigs,
  content,
  reloadScript,
) {
  // Create a new extension registry.
  const registry = asciidoctor.Extensions.create();

  // Register the Kroki extension to handle diagrams.
  kroki.register(registry);

  // Add a docinfo processor to inject the reload script
  // into the head of the HTML.
  registry.docinfoProcessor(function () {
    this.atLocation("head");
    this.process(() => reloadScript);
  });

  // An empty buffer is different from an omitted buffer.
  content ??= fs.readFileSync(file, "utf8");

  // Prepend config headers (if present and enabled).
  if (useAsciidoctorConfigs) {
    const configHeaders = loadAsciidoctorConfigHeaders(file);
    if (configHeaders) {
      content = configHeaders + "\n" + content;
    }
  }

  // Convert with Asciidoctor.js to HTML.
  const html = await asciidoctor.convert(content, {
    standalone: true,
    to_file: false,
    safe: "unsafe",
    base_dir: path.dirname(path.resolve(file)),
    attributes: {
      webfonts: "",
      "data-uri": "",
    },
    extension_registry: registry,
  });

  return html;
}

// convert with local installed Asciidoctor tools
function convertWithAsciidoctorCmd(file, cacheDir, content, reloadScript) {
  const args = [
    "-r",
    "asciidoctor-diagram",
    "-a",
    "toc=auto",
    "-a",
    "data-uri",
    "-o",
    "-",
  ];
  if (content === undefined) {
    args.push(path.resolve(file));
  } else {
    // Preserve relative includes and images when reading the buffer from stdin.
    args.push("-B", path.dirname(path.resolve(file)), "-");
  }

  const childProcess = require("child_process");
  let stdout;
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    stdout = childProcess.execFileSync("asciidoctor", args, {
      cwd: cacheDir,
      input: content,
      maxBuffer: 1024 * 1024 * 100,
    });
  } catch (error) {
    console.log("ERROR: " + error);
    return "<p>An error occurred while creating the preview.</p>" + reloadScript;
  }

  // check if stdout is null
  if (stdout == null) {
    console.log("ERROR: stdout is null");
    return "<p>Error: Nothing to preview!</p>";
  }

  // add script for client registration and refresh event
  // (not perfect, but it works)
  return stdout.toString() + reloadScript;
}

// convert AsciiDoc to HTML
async function convertAsciidocToHtml(
  processor,
  file,
  cacheDir,
  useAsciidoctorConfigs,
  content,
  revision = 0,
) {
  const reloadScript = `<script src="script.js" data-revision="${revision}"></script>`;
  switch (processor) {
    case "js":
      return await convertWithAsciidoctorJs(
        file,
        useAsciidoctorConfigs,
        content,
        reloadScript,
      );
    case "cmd":
      return convertWithAsciidoctorCmd(file, cacheDir, content, reloadScript);
    default:
      return "<p>Error: Invalid converter!</p>";
  }
}

// module exports
module.exports = {
  convertAsciidocToHtml,
};
