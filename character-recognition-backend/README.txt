字体识别后端（给发布者）

这个文件夹不是给最终用户的：
/Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-backend

你只需要做一次：
1. 把这个文件夹部署到一个你自己的 Node 服务上。
2. 配置环境变量：
   OPENAI_API_KEY=你的密钥
3. 可选环境变量：
   CHARACTER_RECOGNITION_MODEL=gpt-5.4-mini
4. 部署完成后，记下你的后端域名，比如：
   https://font-api.yourdomain.com
5. 回去替换这两个文件里的占位域名：
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public/code.js
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public/manifest.json
   或者直接运行这个脚本自动替换：
   /Users/temptrip/Documents/Codex/2026-06-29/figma/prepare-public-plugin.js

完成后会变成：
- 你自己：只部署一次
- 终端用户：不用填 API 密钥，不用双击任何脚本，直接用插件
