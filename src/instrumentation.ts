/**
 * 服务端启动自检（Next.js instrumentation hook）
 *
 * 只做「显眼的安全告警」，不阻断启动：这是单用户自托管工具，
 * 本地开发默认就是免登录，任何硬性拦截都会把用户锁在门外。
 *
 * 覆盖两个最容易踩的坑：
 * 1. 生产环境监听 0.0.0.0 却没设访问密码 —— 服务对同网段/公网完全开放；
 * 2. 访问密码过短。
 */
export async function register(): Promise<void> {
  // 只在 Node.js runtime 执行一次；Edge runtime 没有这些部署语义
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const password = process.env.OMNI_ACCESS_PASSWORD ?? '';
  const production = process.env.NODE_ENV === 'production';
  const hostname = (process.env.HOSTNAME ?? '').trim();
  const loopbackOnly = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';

  if (!production || password) {
    if (password && password.length > 0 && password.length < 8) {
      console.warn(
        '\n[omnicompare] ⚠️  访问密码少于 8 位，暴力破解风险较高。\n' +
          '             建议使用至少 12 位随机字符串，并配合反向代理的 HTTPS 与限速。\n',
      );
    }
    return;
  }

  // 生产环境且未设置密码（这是最危险的组合）
  if (loopbackOnly) {
    console.warn(
      '\n[omnicompare] 未设置 OMNI_ACCESS_PASSWORD：服务未启用访问控制，' +
        `仅监听 ${hostname}，适合本机使用。\n`,
    );
    return;
  }

  console.warn(
    [
      '',
      '[omnicompare] ⚠️  安全提醒：当前是生产模式，但未设置 OMNI_ACCESS_PASSWORD。',
      '             任何能访问此端口的人都可以读写你的全部项目、上传与删除文件。',
      `             监听地址：${hostname || '(默认 0.0.0.0)'}`,
      '',
      '             公网 / 局域网部署请立即设置：',
      "               OMNI_ACCESS_PASSWORD='至少 12 位随机串'",
      '             只在本机使用请绑定回环地址：HOSTNAME=127.0.0.1',
      '',
    ].join('\n'),
  );
}
