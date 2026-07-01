字体识别插件（发布版）

这个文件夹给最终用户用：
/Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public

最终用户怎么用：
1. 打开 Figma 桌面版。
2. 打开任意设计文件。
3. 导入：
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public/manifest.json
4. 运行：
   Plugins -> Development -> 字体识别 20260630-发布版
5. 直接读取图片、框选文字、点击识别。

发布前你自己要做的一次性事情：
1. 先部署后端文件夹：
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-backend
2. 拿到你的后端域名，例如：
   https://font-api.yourdomain.com
3. 把这个域名替换到两个地方：
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public/code.js
   /Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-public/manifest.json
   或者运行：
   node /Users/temptrip/Documents/Codex/2026-06-29/figma/prepare-public-plugin.js https://font-api.yourdomain.com
4. 再把插件给别人用。

说明：
- 终端用户不需要填 API 密钥。
- 终端用户也不需要双击任何脚本。
- 只有你这个发布者需要先把后端部署好。
