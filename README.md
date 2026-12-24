# Anti-Christmas — Interactive Motion Experiments

一个用于收集交互动效产品的 GitHub Pages 展示仓库。每个实验独立放在 `projects/` 下，公共的渲染、色调和声音交互逻辑可以逐步沉淀为可复用模块。

## Projects

- [Voice Christmas · Canvas 2D](./projects/voice-christmas-canvas2d/) — Canvas 2D 声音输入 / 音频文件驱动的动态圣诞森林。
- [Voice Christmas · Three.js](./projects/voice-christmas-threejs/) — Three.js 声音响应的彩色线条圣诞树。

## Local preview

这是纯前端项目。由于麦克风权限和 ES modules 的限制，请通过本地 HTTP 服务预览：

```bash
python -m http.server 8000
```

然后打开 <http://localhost:8000/>。

## GitHub Pages

仓库根目录的 `index.html` 是作品总览页。启用 GitHub Pages 的 `Deploy from a branch`，选择 `main` / `/ (root)` 即可发布。

