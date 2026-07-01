# Character Recognition For Figma

这个仓库包含两部分：

- `character-recognition-public`
  给最终用户导入到 Figma 的插件
- `character-recognition-backend`
  你自己部署一次的后端服务

最简单流程：

1. 先把 `character-recognition-backend` 部署到线上
2. 拿到后端地址
3. 运行：

```bash
node prepare-public-plugin.js https://你的后端域名
```

4. 然后把 `character-recognition-public/manifest.json` 导入 Figma

终端用户不需要：

- 填 API 密钥
- 双击脚本
- 打开终端

文件位置：

- 插件 manifest:
  `/Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-release-repo/character-recognition-public/manifest.json`
- 后端目录:
  `/Users/temptrip/Documents/Codex/2026-06-29/figma/character-recognition-release-repo/character-recognition-backend`
