var BACKEND_URL = "https://font-api.example.com";
var BACKEND_URL_PLACEHOLDER = "https://font-api.example.com";

console.log("CHARACTER_RECOGNITION_PUBLIC_MAIN_20260630");

figma.showUI(__html__, {
  width: 420,
  height: 760
});

figma.ui.onmessage = function (message) {
  if (!message || !message.type) {
    return;
  }

  if (message.type === "check-service") {
    handleCheckService();
    return;
  }

  if (message.type === "load-selection-source") {
    handleLoadSelectionSource();
    return;
  }

  if (message.type === "analyze-image") {
    handleAnalyzeImage(message.payload || {});
    return;
  }

  if (message.type === "close-plugin") {
    figma.closePlugin();
  }
};

function handleCheckService() {
  if (!isBackendConfigured()) {
    post("service-status", {
      ready: false,
      configured: false,
      url: BACKEND_URL,
      message: "发布前请先把 code.js 和 manifest.json 里的后端域名改成你自己的真实地址。"
    });
    return;
  }

  requestService("/api/status", "GET")
    .then(function (status) {
      post("service-status", {
        ready: !!status.configured,
        configured: !!status.configured,
        url: BACKEND_URL,
        message: status.configured
          ? "识别服务已连接，可以直接识别。"
          : "识别服务在线，但后台还没配置 OPENAI_API_KEY。"
      });
    })
    .catch(function (error) {
      post("service-status", {
        ready: false,
        configured: false,
        url: BACKEND_URL,
        message: formatServiceError(error)
      });
    });
}

function handleLoadSelectionSource() {
  post("busy", { message: "正在从画布读取选中的图片..." });

  getSelectedImageSource()
    .then(function (source) {
      if (!source) {
        throw new Error("请先在 Figma 里选中一个带图片填充的图层。");
      }

      post("source-image-loaded", source);
    })
    .catch(function (error) {
      reportAnalysisError(error);
    });
}

function handleAnalyzeImage(payload) {
  if (!payload.imageDataUrl) {
    reportAnalysisError(new Error("框选图片为空，请重新框选后再试。"));
    return;
  }

  if (!isBackendConfigured()) {
    reportAnalysisError(new Error("发布前请先配置后端域名。"));
    return;
  }

  post("busy", { message: "正在识别字体..." });

  requestService("/api/analyze", "POST", {
    imageDataUrl: payload.imageDataUrl,
    fileName: payload.fileName || "crop.png",
    context: payload.context || "",
    cropRect: payload.cropRect || null,
    source: payload.source || null
  })
    .then(function (result) {
      post("analysis-result", result);
    })
    .catch(function (error) {
      reportAnalysisError(error);
    });
}

function requestService(path, method, body) {
  var options = {
    method: method || "GET",
    headers: {}
  };

  if (body) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  return fetch(normalizeUrl(BACKEND_URL) + path, options).then(function (response) {
    if (!response.ok) {
      return response
        .text()
        .then(function (text) {
          throw new Error(extractServiceMessage(text, response.status));
        })
        .catch(function (error) {
          if (error && error.message) {
            throw error;
          }
          throw new Error("识别服务请求失败，状态码 " + response.status + "。");
        });
    }

    return response.json();
  });
}

function extractServiceMessage(text, status) {
  var trimmed = asString(text);
  if (!trimmed) {
    return "识别服务请求失败，状态码 " + status + "。";
  }

  try {
    var parsed = JSON.parse(trimmed);
    if (parsed && parsed.error) {
      return asString(parsed.error);
    }
    if (parsed && parsed.message) {
      return asString(parsed.message);
    }
  } catch (error) {}

  return trimmed;
}

function getSelectedImageSource() {
  return new Promise(function (resolve, reject) {
    try {
      var descriptor = findSelectionImageDescriptor();

      if (!descriptor) {
        resolve(null);
        return;
      }

      var image = figma.getImageByHash(descriptor.paint.imageHash);
      if (!image) {
        reject(new Error("Figma 无法读取当前选中图片的数据。"));
        return;
      }

      image
        .getBytesAsync()
        .then(function (bytes) {
          resolve({
            kind: "selection",
            label: descriptor.node.name || "已选图片",
            nodeName: descriptor.node.name || "已选图片",
            nodeType: descriptor.node.type,
            mimeType: detectMimeType(bytes),
            width: getNodeDimension(descriptor.node, "width"),
            height: getNodeDimension(descriptor.node, "height"),
            bytes: toNumberArray(bytes)
          });
        })
        .catch(function (error) {
          reject(error);
        });
    } catch (error) {
      reject(error);
    }
  });
}

function findSelectionImageDescriptor() {
  var selection = figma.currentPage.selection || [];
  var index = 0;

  while (index < selection.length) {
    var match = findImageInNode(selection[index]);
    if (match) {
      return match;
    }
    index += 1;
  }

  return null;
}

function findImageInNode(node) {
  var queue = [node];
  var pointer = 0;

  while (pointer < queue.length) {
    var current = queue[pointer];
    pointer += 1;

    if (!current || current.visible === false) {
      continue;
    }

    var paint = getImagePaint(current);
    if (paint) {
      return {
        node: current,
        paint: paint
      };
    }

    if ("children" in current && current.children && typeof current.children.length === "number") {
      var childIndex = 0;
      while (childIndex < current.children.length) {
        queue.push(current.children[childIndex]);
        childIndex += 1;
      }
    }
  }

  return null;
}

function getImagePaint(node) {
  if (!node || !("fills" in node)) {
    return null;
  }

  var fills = node.fills;
  if (!fills || typeof fills.length !== "number") {
    return null;
  }

  var index = 0;
  while (index < fills.length) {
    var paint = fills[index];
    if (paint && paint.type === "IMAGE" && paint.visible !== false && paint.imageHash) {
      return paint;
    }
    index += 1;
  }

  return null;
}

function detectMimeType(bytes) {
  if (bytes && bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }

  if (bytes && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    bytes &&
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return "image/png";
}

function toNumberArray(bytes) {
  var result = [];
  var index = 0;

  while (index < bytes.length) {
    result.push(bytes[index]);
    index += 1;
  }

  return result;
}

function getNodeDimension(node, key) {
  if (node && typeof node[key] === "number" && isFinite(node[key])) {
    return Math.round(node[key]);
  }

  return null;
}

function post(type, payload) {
  figma.ui.postMessage({
    type: type,
    payload: payload
  });
}

function reportAnalysisError(error) {
  var message = formatAnalysisError(error);

  try {
    post("analysis-error", { message: message });
  } catch (uiError) {
    console.log("无法发送错误到 UI：", formatAnalysisError(uiError));
  }

  figma.notify(message, {
    error: true,
    timeout: 3500
  });
}

function isBackendConfigured() {
  var normalized = normalizeUrl(BACKEND_URL);
  return !!normalized && normalized !== BACKEND_URL_PLACEHOLDER;
}

function normalizeUrl(value) {
  return asString(value).replace(/\/+$/, "");
}

function formatServiceError(error) {
  var message = asString(error && error.message ? error.message : error);

  if (!isBackendConfigured()) {
    return "发布前请先把 code.js 和 manifest.json 里的后端域名改成你自己的真实地址。";
  }

  if (!message) {
    return "识别服务暂时不可用，请稍后再试。";
  }

  if (/network request failed/i.test(message) || /failed to fetch/i.test(message) || /refused/i.test(message)) {
    return "识别服务暂时不可用，请检查后端是否在线。";
  }

  return message;
}

function formatAnalysisError(error) {
  var message = asString(error && error.message ? error.message : error);

  if (!message) {
    return "识别失败。";
  }

  if (/network request failed/i.test(message) || /failed to fetch/i.test(message) || /refused/i.test(message)) {
    return "识别服务暂时不可用，请稍后再试。";
  }

  return message;
}

function asString(value) {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" && isFinite(value)) {
    return String(value);
  }
  return "";
}
n "";
}
