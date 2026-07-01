var http = require("http");
var https = require("https");

var PORT = Number(process.env.PORT || process.env.CHARACTER_RECOGNITION_PORT || 3000);
var HOST = "0.0.0.0";
var MODEL = process.env.CHARACTER_RECOGNITION_MODEL || "gpt-5.4-mini";
var OPENAI_API_KEY = asString(process.env.OPENAI_API_KEY);
var MAX_BODY_BYTES = 20 * 1024 * 1024;

var ANALYSIS_INSTRUCTIONS = [
  "你是一名细致的字体设计师和字库管理员。",
  "请分析上传的图片，并识别裁切文字区域里最可能使用的字体家族。",
  "只返回合法 JSON，结构必须完全如下：",
  "{",
  '  "summary": "一句话总结",',
  '  "detected_text": "图片里可见的文字，可精确也可近似",',
  '  "language": "Latin|Cyrillic|CJK|Arabic|Mixed|Unknown",',
  '  "confidence": 0,',
  '  "best_guess": {',
  '    "family": "真实存在的字体家族名，或 Unknown",',
  '    "style": "字重或样式",',
  '    "confidence": 0,',
  '    "classification": "Sans-serif|Serif|Display|Script|Monospace|Blackletter|Other",',
  '    "reason": "简短说明"',
  "  },",
  '  "candidates": [',
  '    { "family": "字体家族", "style": "样式", "confidence": 0, "classification": "字体分类", "reason": "简短说明" }',
  "  ],",
  '  "traits": {',
  '    "classification": "字体分类",',
  '    "serifs": "none|bracketed|slab|hairline|unknown",',
  '    "contrast": "low|medium|high|unknown",',
  '    "width": "condensed|normal|extended|unknown",',
  '    "x_height": "low|medium|high|unknown",',
  '    "weight": "thin|light|regular|medium|semibold|bold|black|unknown",',
  '    "corners": "sharp|rounded|mixed|unknown"',
  "  },",
  '  "recommended_google_fonts": ["只写字体家族名"],',
  '  "notes": ["简短备注"],',
  '  "custom_font_risk": "low|medium|high"',
  "}",
  "规则：",
  "1. 只使用真实存在的字体家族名称，不要编造名字。",
  "2. 如果不能确定精确字体，请返回最接近的真实候选，并降低置信度。",
  "3. 如果图片质量较差，或字体可能是定制字体，请在 notes 里说明。",
  "4. 推理尽量简洁，并基于可见字形特征。",
  "5. 不要用 markdown 代码块包裹 JSON，也不要添加额外解释文字。",
  "6. summary、reason、notes 用简体中文输出，但 JSON 键名和枚举值保持不变。"
].join("\n");

var server = http.createServer(function (req, res) {
  withCors(res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  var path = normalizePath(req.url);

  if (req.method === "GET" && path === "/") {
    sendHtml(res, renderHomePage());
    return;
  }

  if (req.method === "GET" && path === "/api/status") {
    sendJson(res, 200, {
      ok: true,
      configured: !!OPENAI_API_KEY,
      model: MODEL,
      message: OPENAI_API_KEY
        ? "识别服务已就绪。"
        : "服务已启动，但后台环境变量 OPENAI_API_KEY 还没配置。"
    });
    return;
  }

  if (req.method === "POST" && path === "/api/analyze") {
    handleAnalyze(req, res);
    return;
  }

  sendJson(res, 404, { error: "找不到这个接口。" });
});

server.listen(PORT, HOST, function () {
  console.log("Character Recognition Backend running on port " + PORT);
});

server.on("error", function (error) {
  console.error(error);
});

function handleAnalyze(req, res) {
  if (!OPENAI_API_KEY) {
    sendJson(res, 500, {
      error: "服务端还没配置 OPENAI_API_KEY。"
    });
    return;
  }

  readJsonBody(req)
    .then(function (body) {
      if (!body || !asString(body.imageDataUrl)) {
        throw new Error("缺少图片数据，无法识别。");
      }

      return requestOpenAIAnalysis(body);
    })
    .then(function (result) {
      sendJson(res, 200, result);
    })
    .catch(function (error) {
      sendJson(res, 400, {
        error: formatError(error)
      });
    });
}

function requestOpenAIAnalysis(payload) {
  var requestBody = {
    model: MODEL,
    max_output_tokens: 1600,
    input: [
      {
        role: "developer",
        content: [
          {
            type: "input_text",
            text: ANALYSIS_INSTRUCTIONS
          }
        ]
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: buildUserPrompt(payload)
          },
          {
            type: "input_image",
            image_url: payload.imageDataUrl
          }
        ]
      }
    ]
  };

  return postJson({
    hostname: "api.openai.com",
    path: "/v1/responses",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + OPENAI_API_KEY
    }
  }, requestBody).then(function (responseBody) {
    var rawText = getResponseText(responseBody);

    if (!rawText) {
      throw new Error("模型返回为空。");
    }

    return normalizeAnalysis(parseAnalysis(rawText), rawText);
  });
}

function buildUserPrompt(payload) {
  var source = payload && payload.source ? payload.source : {};
  var cropRect = payload && payload.cropRect ? payload.cropRect : null;
  var context = asString(payload && payload.context);
  var label = asString(payload && payload.fileName) || asString(source.label) || "框选文字区域";

  var parts = [
    "请分析附件中框选区域里的字体。",
    "重点看框选内的文字，不要把注意力放在整张原图上。",
    "请返回最接近的真实字体候选，并描述可见的字形特征。",
    "来源标签：" + label + "。"
  ];

  if (cropRect) {
    parts.push(
      "原图中的框选坐标：x=" +
        cropRect.x +
        "，y=" +
        cropRect.y +
        "，width=" +
        cropRect.width +
        "，height=" +
        cropRect.height +
        "。"
    );
  }

  if (context) {
    parts.push("补充说明：" + context + "。");
  }

  return parts.join("\n");
}

function postJson(requestOptions, body) {
  return new Promise(function (resolve, reject) {
    var payload = JSON.stringify(body);
    var options = cloneObject(requestOptions);
    options.headers = cloneObject(requestOptions.headers || {});
    options.headers["Content-Length"] = Buffer.byteLength(payload);

    var request = https.request(options, function (response) {
      readTextBody(response)
        .then(function (text) {
          var parsed = text ? JSON.parse(text) : {};

          if (response.statusCode < 200 || response.statusCode >= 300) {
            throw new Error(extractApiMessage(parsed, response.statusCode));
          }

          resolve(parsed);
        })
        .catch(function (error) {
          reject(error);
        });
    });

    request.on("error", function (error) {
      reject(new Error("连接 OpenAI 失败：" + formatError(error)));
    });

    request.write(payload);
    request.end();
  });
}

function readJsonBody(req) {
  return readTextBody(req).then(function (text) {
    if (!text) {
      return {};
    }

    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error("请求内容不是合法 JSON。");
    }
  });
}

function readTextBody(stream) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;

    stream.on("data", function (chunk) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("上传的图片太大了，请缩小一点再试。"));
        stream.destroy();
        return;
      }

      chunks.push(chunk);
    });

    stream.on("end", function () {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    stream.on("error", function (error) {
      reject(error);
    });
  });
}

function sendJson(res, status, payload) {
  var body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function sendHtml(res, html) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html)
  });
  res.end(html);
}

function withCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
}

function normalizePath(url) {
  return asString(url || "/").split("?")[0] || "/";
}

function cloneObject(value) {
  var result = {};
  var keys = Object.keys(value || {});
  var index = 0;

  while (index < keys.length) {
    result[keys[index]] = value[keys[index]];
    index += 1;
  }

  return result;
}

function renderHomePage() {
  var statusText = OPENAI_API_KEY ? "服务已就绪" : "缺少 OPENAI_API_KEY";

  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    "<title>字体识别后端</title>",
    "<style>",
    "body { margin: 0; font-family: Arial, sans-serif; background: #f6f7fb; color: #111827; }",
    ".wrap { max-width: 760px; margin: 0 auto; padding: 24px; display: grid; gap: 16px; }",
    ".card { background: #fff; border: 1px solid #d9dfeb; border-radius: 14px; padding: 18px; }",
    "h1, p { margin: 0; }",
    "h1 { font-size: 24px; margin-bottom: 8px; }",
    ".muted { color: #6b7280; font-size: 13px; line-height: 1.6; }",
    ".status { margin-top: 12px; padding: 12px 14px; border-radius: 10px; background: #eef2f7; font-size: 13px; }",
    ".mono { font-family: Menlo, Monaco, monospace; word-break: break-all; }",
    "</style>",
    "</head>",
    "<body>",
    '<div class="wrap">',
    '<div class="card">',
    "<h1>字体识别后端</h1>",
    '<p class="muted">这个页面是给发布者看的健康检查页。终端用户不需要打开它。</p>',
    '<div class="status">当前状态：' + statusText + "</div>",
    '<p class="muted" style="margin-top: 10px">当前模型：<span class="mono">' + MODEL + "</span></p>",
    "</div>",
    "</div>",
    "</body>",
    "</html>"
  ].join("");
}

function parseAnalysis(rawText) {
  var jsonBlock = extractFirstJsonObject(rawText);
  if (!jsonBlock) {
    return {
      summary: asString(rawText) || "未返回结构化结果。",
      detectedText: "",
      language: "未知",
      confidence: null,
      customFontRisk: "unknown",
      bestGuess: null,
      candidates: [],
      traits: {},
      recommendedGoogleFonts: [],
      notes: asString(rawText) ? [asString(rawText)] : []
    };
  }

  try {
    return parseJsonWithRepair(jsonBlock);
  } catch (error) {
    return {
      summary: "模型返回了类似 JSON 的内容，但解析失败。",
      detectedText: "",
      language: "未知",
      confidence: null,
      customFontRisk: "unknown",
      bestGuess: null,
      candidates: [],
      traits: {},
      recommendedGoogleFonts: [],
      notes: [asString(rawText), "解析错误：" + formatError(error)]
    };
  }
}

function parseJsonWithRepair(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return JSON.parse(text.replace(/,\s*([}\]])/g, "$1"));
  }
}

function normalizeAnalysis(data, rawText) {
  var candidates = normalizeCandidates(pick(data, "candidates"));
  var bestGuess = normalizeCandidate(pick(data, "best_guess", "bestGuess"));
  var confidence = normalizeConfidence(pick(data, "confidence"));
  var notes = normalizeStringList(pick(data, "notes"), 6);
  var googleFonts = normalizeStringList(pick(data, "recommended_google_fonts", "recommendedGoogleFonts"), 6);

  if (!bestGuess && candidates.length) {
    bestGuess = candidates[0];
  }

  if (bestGuess && !candidates.length) {
    candidates.push(bestGuess);
  }

  if (confidence === null && bestGuess && bestGuess.confidence !== null) {
    confidence = bestGuess.confidence;
  }

  if (!notes.length && asString(rawText)) {
    notes.push(asString(rawText));
  }

  return {
    summary:
      asString(pick(data, "summary")) ||
      (bestGuess ? bestGuess.family + " 是当前最可能的匹配。" : "已根据图片生成接近的字体候选。"),
    detectedText: asString(pick(data, "detected_text", "detectedText")),
    language: asString(pick(data, "language")) || "未知",
    confidence: confidence,
    customFontRisk: normalizeRisk(pick(data, "custom_font_risk", "customFontRisk")),
    bestGuess: bestGuess,
    candidates: candidates,
    traits: normalizeTraits(pick(data, "traits")),
    recommendedGoogleFonts: googleFonts,
    notes: notes
  };
}

function normalizeCandidates(value) {
  var list = value && value.length ? value : [];
  var result = [];
  var index = 0;

  while (index < list.length && result.length < 5) {
    var candidate = normalizeCandidate(list[index]);
    if (candidate) {
      result.push(candidate);
    }
    index += 1;
  }

  return result;
}

function normalizeCandidate(candidate) {
  if (!candidate || typeof candidate !== "object") {
    return null;
  }

  var family = asString(pick(candidate, "family", "name"));
  if (!family) {
    return null;
  }

  return {
    family: family,
    style: asString(pick(candidate, "style", "weight")) || "常规",
    confidence: normalizeConfidence(pick(candidate, "confidence")),
    classification: asString(pick(candidate, "classification")),
    reason: asString(pick(candidate, "reason", "note", "notes"))
  };
}

function normalizeTraits(value) {
  if (!value || typeof value !== "object") {
    return {};
  }

  var result = {};
  copyTrait(result, "classification", pick(value, "classification"));
  copyTrait(result, "serifs", pick(value, "serifs"));
  copyTrait(result, "contrast", pick(value, "contrast"));
  copyTrait(result, "width", pick(value, "width"));
  copyTrait(result, "xHeight", pick(value, "x_height", "xHeight"));
  copyTrait(result, "weight", pick(value, "weight"));
  copyTrait(result, "corners", pick(value, "corners"));
  return result;
}

function copyTrait(target, key, value) {
  var text = asString(value);
  if (text) {
    target[key] = text;
  }
}

function normalizeStringList(value, limit) {
  var list = value && value.length ? value : [];
  var result = [];
  var seen = {};
  var index = 0;

  while (index < list.length && result.length < limit) {
    var text = asString(list[index]);
    var lowered = text.toLowerCase();
    if (text && !seen[lowered]) {
      seen[lowered] = true;
      result.push(text);
    }
    index += 1;
  }

  return result;
}

function normalizeRisk(value) {
  var text = asString(value).toLowerCase();
  if (text === "low" || text === "medium" || text === "high") {
    return text;
  }
  return "unknown";
}

function normalizeConfidence(value) {
  if (typeof value === "number" && isFinite(value)) {
    if (value >= 0 && value <= 1) {
      return clamp(Math.round(value * 100), 0, 100);
    }
    return clamp(Math.round(value), 0, 100);
  }

  if (typeof value === "string") {
    var match = value.match(/(\d+(?:\.\d+)?)\s*%/);
    if (match) {
      return clamp(Math.round(Number(match[1])), 0, 100);
    }
  }

  return null;
}

function extractFirstJsonObject(input) {
  var start = input.indexOf("{");
  if (start === -1) {
    return null;
  }

  var depth = 0;
  var inString = false;
  var escaping = false;
  var index = start;

  while (index < input.length) {
    var char = input.charAt(index);

    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (char === "\\") {
        escaping = true;
      } else if (char === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      index += 1;
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return input.slice(start, index + 1);
      }
    }

    index += 1;
  }

  return null;
}

function getResponseText(responseBody) {
  if (responseBody && typeof responseBody.output_text === "string" && asString(responseBody.output_text)) {
    return asString(responseBody.output_text);
  }

  var chunks = [];
  var output = responseBody && responseBody.output ? responseBody.output : [];
  var itemIndex = 0;

  while (itemIndex < output.length) {
    var item = output[itemIndex];
    var content = item && item.content ? item.content : [];
    var contentIndex = 0;

    while (contentIndex < content.length) {
      var piece = content[contentIndex];
      if (piece && typeof piece.text === "string" && asString(piece.text)) {
        chunks.push(asString(piece.text));
      }
      contentIndex += 1;
    }
    itemIndex += 1;
  }

  return asString(chunks.join("\n"));
}

function extractApiMessage(body, status) {
  if (body && body.error && body.error.message) {
    return String(body.error.message);
  }

  if (body && body.message) {
    return String(body.message);
  }

  if (body && body.detail) {
    return String(body.detail);
  }

  var outputText = getResponseText(body);
  if (outputText) {
    return outputText;
  }

  return "请求失败，状态码 " + status + "。";
}

function pick(object) {
  if (!object || typeof object !== "object") {
    return undefined;
  }

  var index = 1;
  while (index < arguments.length) {
    if (Object.prototype.hasOwnProperty.call(object, arguments[index])) {
      return object[arguments[index]];
    }
    index += 1;
  }

  return undefined;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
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

function formatError(error) {
  if (error && typeof error.message === "string" && error.message) {
    return error.message;
  }

  return String(error || "未知错误");
}
