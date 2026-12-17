/**
 * DSH 插件模板（浏览器半侧 / lazy-CJS bundle）。
 *
 * 关键约束：
 *   1. 必须用 `window.__ModuleLoader__.load({ id: <包名>, factory })` 形式，
 *      不能有顶层 import/export，不能依赖构建链。
 *   2. 槽位注册放在 `ctx.inject(['slots', 'remote'], scope => ...)` 里；
 *      在 apply 阶段直接读 `scope.remote` 会中断注册。
 *   3. `settings.section.icon` 与 `settings.section` 使用同一个 id。
 *   4. 只使用宿主主题令牌，不使用原生 select 与渐变。
 */
window.__ModuleLoader__.load({
  id: '@example/dsh-plugin-demo-client',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    const NS = 'plugin-demo-client'

    const zh = {
      locale: 'zh',
      nav: '插件示例',
      title: '插件示例',
      intro: '一个最小的 DSH 插件：命令 + 设置面板。',
      loading: '读取中…',
      greeting: '问候语',
      displayMode: '展示模式',
      error: '读取失败',
      noSession: '没有活动会话。请先打开一个对话。',
      unavailable: '命令桥不可用。',
      empty: '命令没有返回内容。',
      contract: '面板数据版本不匹配，请升级插件。',
    }
    const en = {
      locale: 'en',
      nav: 'Plugin Demo',
      title: 'Plugin Demo',
      intro: 'A minimal DSH plugin: command + settings panel.',
      loading: 'Loading…',
      greeting: 'Greeting',
      displayMode: 'Display mode',
      error: 'Failed to load',
      noSession: 'No active session. Open a conversation first.',
      unavailable: 'Command bridge unavailable.',
      empty: 'Command returned no output.',
      contract: 'Panel contract mismatch; upgrade the plugin.',
    }
    const messages = { zh, en }

    function makeT(locale) {
      const dict = messages[locale === 'en' ? 'en' : 'zh']
      return (key, vars = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
    }

    const CSS = `
.dpd-root { display: grid; gap: 12px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.dpd-title { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; }
.dpd-intro { margin: 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.dpd-card { padding: 16px; border-radius: var(--dsw-radius-lg, 16px); background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, transparent)); border: .5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, transparent)); }
.dpd-kv { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 7px 12px; margin: 0; }
.dpd-k { color: var(--dsw-alias-label-tertiary); }
.dpd-v { margin: 0; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dpd-muted { margin: 0; color: var(--dsw-alias-label-tertiary); }
.dpd-error { margin: 0; color: var(--dsw-alias-state-error-primary); }
`
    function injectStyleOnce() {
      if (typeof document === 'undefined') return
      const tagId = '@example/dsh-plugin-demo-client/section.css'
      const query = 'style[data-plugin-css=' + JSON.stringify(tagId) + ']'
      if (document.querySelector(query) !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = '@example/dsh-plugin-demo-client'
      tag.dataset.pluginCss = tagId
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    function SectionNavIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M2.6 4.2l3.8 3.6-3.8 3.6', key: 'p1' }),
        h('path', { d: 'M7.4 11.8h6', key: 'p2' }),
      )
    }

    function DemoSection({ readStatus, t }) {
      const [state, setState] = React.useState({ status: 'loading' })
      const tr = typeof t === 'function' ? t : makeT('zh')
      const locale = tr('locale') === 'en' ? 'en' : 'zh'

      React.useEffect(() => {
        let alive = true
        Promise.resolve(readStatus(locale)).then((result) => {
          if (!alive) return
          setState({ status: 'ready', result })
        }).catch(() => {
          if (alive) setState({ status: 'error', kind: 'failed' })
        })
        return () => { alive = false }
      }, [readStatus, locale])

      let body = null
      if (state.status === 'loading') {
        body = h('p', { className: 'dpd-muted' }, tr('loading'))
      } else if (state.status === 'ready' && state.result?.kind === 'ok') {
        const data = state.result.data ?? {}
        body = h('div', { className: 'dpd-kv' },
          h('span', { className: 'dpd-k' }, tr('greeting')),
          h('span', { className: 'dpd-v' }, String(data.greeting ?? '—')),
          h('span', { className: 'dpd-k' }, tr('displayMode')),
          h('span', { className: 'dpd-v' }, String(data.displayMode ?? '—')),
        )
      } else {
        const kind = state.kind ?? state.result?.kind ?? 'failed'
        const key = kind === 'no-session' ? 'noSession'
          : kind === 'unavailable' ? 'unavailable'
            : kind === 'empty' ? 'empty'
              : kind === 'contract' ? 'contract'
                : 'error'
        body = h('p', { className: 'dpd-error', role: 'alert' }, tr(key))
      }

      return h('div', { className: 'dpd-root' },
        h('h2', { className: 'dpd-title' }, tr('title')),
        h('p', { className: 'dpd-intro' }, tr('intro')),
        h('div', { className: 'dpd-card' }, body),
      )
    }

    const MAX_SESSION_CANDIDATES = 5

    /** 取候选会话 id：优先会话列表缓存；拿不到返回空，不编造 id。 */
    function resolveSessionIds(sessions) {
      if (sessions == null) return []
      try {
        const items = sessions.manager != null && sessions.manager.listSnapshotCache != null
          ? sessions.manager.listSnapshotCache.items
          : undefined
        if (Array.isArray(items) && items.length > 0) {
          return items
            .filter((row) => row != null && typeof row.sessionId === 'string')
            .slice()
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
            .slice(0, MAX_SESSION_CANDIDATES)
            .map((row) => row.sessionId)
        }
      } catch { /* 宿主内部结构变化时降级为“没有会话” */ }
      return []
    }

    const inject = ['slots', 'locale', 'remote.commands']

    function apply(ctx) {
      injectStyleOnce()
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, messages), 'plugin-demo-client: dictionaries')

      const localeService = ctx.locale
      const activeLocale = () => {
        try {
          const snap = localeService?.getSnapshot?.()
          return snap?.active === 'en' ? 'en' : 'zh'
        } catch {
          return 'zh'
        }
      }

      ctx.inject(['slots', 'remote'], (scope) => {
        const readStatus = async (localeArg) => {
          const sessions = typeof scope.get === 'function' ? scope.get('sessions') : undefined
          const candidates = resolveSessionIds(sessions)
          if (candidates.length === 0) return { kind: 'no-session' }
          const bridge = scope.remote
          if (bridge == null || bridge.commands == null || typeof bridge.commands.execute !== 'function') {
            return { kind: 'unavailable' }
          }
          const loc = typeof localeArg === 'string' && localeArg !== '' ? localeArg : activeLocale()
          const line = loc === 'en' ? '/plugindemo --json --locale en' : '/plugindemo --json'
          let lastDetail = null
          for (const sessionId of candidates) {
            const result = await bridge.commands.execute(sessionId, line, [])
            if (result == null || result.ok !== true) {
              lastDetail = result?.error?.message ?? 'bridge-rejected'
              continue
            }
            if (result.value === undefined) { lastDetail = 'unknown-command'; continue }
            const outcome = result.value.result
            if (outcome != null && outcome.kind === 'error') { lastDetail = String(outcome.text); continue }
            const text = outcome != null ? outcome.text : undefined
            if (typeof text !== 'string' || text.length === 0) return { kind: 'empty' }
            let data
            try { data = JSON.parse(text) } catch { return { kind: 'empty' } }
            if (data?.contract !== 'plugin-demo/1') return { kind: 'contract' }
            return { kind: 'ok', data, sessionId }
          }
          return { kind: 'failed', detail: candidates.length > 1 ? `${lastDetail}（tried ${candidates.length}）` : lastDetail }
        }

        scope.slots.inject('settings.section.icon', () => scope.slots.register({
          name: 'settings.section.icon',
          id: 'plugin-demo',
          order: 80,
        }, SectionNavIcon))

        scope.slots.inject('settings.section', () => scope.slots.register({
          name: 'settings.section',
          id: 'plugin-demo',
          order: 80,
          label: () => t('nav'),
          locale: NS,
          inject: () => ({ readStatus }),
        }, DemoSection))
      })
    }

    exports.apply = apply
    exports.inject = inject
    exports.DemoSection = DemoSection
    exports.SectionNavIcon = SectionNavIcon
    exports.messages = messages
    return module.exports
  },
})
