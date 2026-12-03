import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* 构建期不再豁免类型错误：类型门禁一旦放行，CI 的 tsc 就成了唯一防线，
     本地/第三方构建会带着类型错误直接产出产物。CI 仍会独立跑 tsc 与 eslint。 */
  /* 2026-10 重新启用 StrictMode（曾因早期测量类 effect 不耐受双执行而关闭）：
     拆分后的 effect 已全部幂等（测量重入无害、初始化 fetch 有 cancelled 标志、
     计时器 cleanup 正确配对），双执行暴露不出新问题；保留 React 官方的
     开发期防线（effect 副作用/不可重入 bug 的免费体检）。 */
  reactStrictMode: true,
  /* 关闭 Next.js 开发态左下角的 “N” 调试圆标：它只属于框架开发指示器，
     会出现在录屏与截图里，且对使用者没有意义。生产构建本来就不显示。 */
  devIndicators: false,
  /* 不要把运行时用户数据、测试产物和文档打进 standalone。
     Next 会因动态 fs 调用把项目根目录下的大文件一并追踪；data/ 可能有数 GB 视频，
     既拖慢构建，也可能在 Windows 上触发 copyfile EBADF，甚至写满磁盘。
     这些目录在运行时由 OMNI_DATA_DIR / 项目根路径读取，不需要随产物复制。 */
  outputFileTracingExcludes: {
    '*': [
      './data/**/*',
      './backups/**/*',
      './scripts/**/*',
      './docs/**/*',
      './.git/**/*',
    ],
  },
};

export default nextConfig;
