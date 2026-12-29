// controllers/api.js

// local modules
const data = require("../data.js");
const helper = require("../helper.js");

// send server infos
exports.getServer = (req, res) => {
  console.log("API: Sending json server");
  res.json({
    version: `Node.js ${process.version}`,
    uptime: Math.floor(process.uptime()),
    pid: process.pid,
    arch: process.arch,
    clients: data.clients.length,
  });
};

// send config options
exports.getOptions = (req, res) => {
  console.log("API: Sending json file");
  res.json({
    converter: data.config.asciidoc.converter,
    useAsciidoctorConfigs: data.config.useAsciidoctorConfigs,
  });
};

// receive config options
exports.setOptions = (req, res) => {
  // get received data
  const newConverter = req.body.options.converter;
  const newUseAsciidoctorConfigs = req.body.options.use_asciidoctor_configs;

  // check the given newConverter
  if (helper.isValidConverter(newConverter)) {
    console.log(`API: Receiving valid converter '${newConverter}'`);
    data.config.asciidoc.converter = newConverter;
  } else {
    console.log(`API: Receiving invalid converter '${newConverter}'`);
    res.status(400);
    res.end();
  }

  // check the given newUseAsciidoctorConfigs
  if (typeof newUseAsciidoctorConfigs === "boolean") {
    console.log(
      `API: Receiving valid use_asciidoctor_configs '${newUseAsciidoctorConfigs}'`,
    );
    data.config.useAsciidoctorConfigs = newUseAsciidoctorConfigs;
  } else {
    console.log(
      `API: Receiving invalid use_asciidoctor_configs '${newUseAsciidoctorConfigs}'`,
    );
    res.status(400);
    res.end();
  }

  res.status(204);
  res.end();
};

// send preview
exports.getPreview = (req, res) => {
  console.log("API: Sending json file");
  res.json({
    file: {
      path: data.preview.filepath,
      position: data.preview.position,
    },
  });
};

// receive preview
exports.setPreview = (req, res) => {
  const { filepath, position, content } = req.body?.preview ?? {};
  const { extensions } = data.config.asciidoc;
  // A named buffer may not exist on disk until its first save.
  if (
    typeof filepath !== "string" ||
    !helper.isFileExtension(filepath, extensions) ||
    (content === undefined
      ? !helper.isReadableFile(filepath)
      : !data.config.live || typeof content !== "string")
  ) {
    res.status(400);
    return res.end();
  }

  res.status(data.preview.filepath ? 204 : 201);
  data.preview.filepath = filepath;
  data.preview.position = position;
  data.preview.content = content;
  data.preview.revision++;
  // The text may have changed even if the path and position are the same.
  exports.notifyClientsToUpdate();
  res.end();
};

// send hi message
exports.hi = (req, res) => {
  res.status(200);
  res.json({
    hi: "Coffee please",
  });
};

// receive action: subscribe client
exports.subscribe = (req, res) => {
  console.log("API: Receiving subscription");

  // send header keep alive
  const headers = {
    "Content-Type": "text/event-stream",
    Connection: "keep-alive",
    "Cache-Control": "no-cache",
  };
  res.writeHead(200, headers);

  // store client response
  const clientId = Date.now();
  const newClient = { id: clientId, response: res };
  data.clients.push(newClient);
  res.write("you are subscribed\n");
  // A slow conversion can finish after the next edit was already sent.
  if (Number(req.query?.revision) < data.preview.revision) {
    res.write(`data: ${data.preview.position}\n\n`);
  }
  console.log(`Server: Client '${clientId}' registered`);

  // listen for client 'close' requests
  req.on("close", () => {
    console.log(`Server: Client '${clientId}' connection closed`);
    data.clients = data.clients.filter((client) => client !== newClient);
  });
};

// receive action: notify clients
exports.notify = (req, res) => {
  exports.notifyClientsToUpdate();
  res.status(204); // No Content
  res.end();
};

// receive action: stop server
exports.stop = (req, res) => {
  console.log("API: Receiving server stop");
  exports.notifyClientsToClose();
  res.status(204); // No Content
  res.end();
  helper.waitToClose(data.server);
};

// send update notify to all clients
exports.notifyClientsToUpdate = () => {
  console.log("Server: Notify all clients to update");
  data.clients.forEach((client) =>
    client.response.write(`data: ${data.preview.position}\n\n`),
  );
};

// send close notify to all clients
exports.notifyClientsToClose = () => {
  data.preview.isFinished = true;

  // remove build cache (only for local asciidoctor command)
  if (data.config.asciidoc.converter == "cmd") {
    const childProcess = require("child_process");
    childProcess.execSync("rm -rf " + data.config.cachedir);
  }

  console.log("Server: Notify all clients to close");
  data.clients.forEach((client) => client.response.end("data: close\n\n"));
};
