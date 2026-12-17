/**
 * 浏览器半侧只有 lazy-CJS bundle，通过 package.json 的 `exports["./client"]`
 * 与 `dsh.client` 声明被宿主加载；node 半侧的 apply 为空即可。
 */
export function apply() {}
