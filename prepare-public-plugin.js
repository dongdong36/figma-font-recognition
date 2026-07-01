var fs = require("fs");
var path = require("path");

var rootDir = __dirname;
var pluginDir = path.join(rootDir, "character-recognition-public");
var codePath = path.join(pluginDir, "code.js");
var manifestPath = path.join(pluginDir, "manifest.json");
var placeholder = "https://your-backend.example.com";
var backendUrl = normalizeUrl(process.argv[2]);

if (!backendUrl) {
  console.error("用法：node prepare-public-plugin.js https://你的后端域名");
  process.exit(1);
}

if (!/^https:\/\//i.test(backendUrl)) {
  console.error("后端地址必须是 https:// 开头。");
  process.exit(1);
}

replaceInFile(codePath, placeholder, backendUrl);
replaceInManifest(manifestPath, backendUrl);

console.log("已更新发布版插件域名：");
console.log(backendUrl);
console.log("code.js:");
console.log(codePath);
console.log("manifest.json:");
console.log(manifestPath);

function normalizeUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function replaceInFile(filePath, searchValue, replaceValue) {
  var content = fs.readFileSync(filePath, "utf8");
  if (content.indexOf(searchValue) === -1) {
    console.log("提示：文件里没有找到占位地址，跳过替换：");
    console.log(filePath);
    return;
  }

  fs.writeFileSync(filePath, content.split(searchValue).join(replaceValue));
}

function replaceInManifest(filePath, backendUrlValue) {
  var manifest = JSON.parse(fs.readFileSync(filePath, "utf8"));
  manifest.networkAccess = manifest.networkAccess || {};
  manifest.networkAccess.allowedDomains = [backendUrlValue];
  fs.writeFileSync(filePath, JSON.stringify(manifest, null, 2) + "\n");
}
