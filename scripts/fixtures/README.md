# UI 测试视频夹具

`focus-1.webm` ~ `focus-4.webm` 是 `scripts/ui-smoke-test.mjs` 的四视频专注模式测试素材：

- 640×360，1.2 秒，VP8 / WebM，无音轨，约 8KB/个
- 四种纯色，用于验证逐个播放顺序、自动连播、暂停/切换和“直连原始文件”
- 不依赖 ffmpeg / 网络，CI 可直接使用

重新生成（可选）：

```bash
for i in 1 2 3 4; do
  ffmpeg -hide_banner -loglevel error \
    -f lavfi -i "color=c=0x1d4ed8:s=640x360:d=1.2" \
    -c:v libvpx -b:v 300k -an -y "scripts/fixtures/focus-$i.webm"
done
```

颜色可改；测试只依赖文件名、顺序、640×360 与时长。
