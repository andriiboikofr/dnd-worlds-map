import { useState } from 'react'
import { getConfig, inviteLink, isConfigured, setConfig } from './github'

/** Your name, and (once, by whoever owns the campaign) the GitHub repository to sync with. */
export function Settings({ invited, onClose }: { invited: boolean; onClose: () => void }) {
  const [cfg, setCfg] = useState(getConfig)
  const [copied, setCopied] = useState(false)
  const set = (patch: Partial<typeof cfg>) => { setCfg({ ...cfg, ...patch }); setCopied(false) }

  return (
    <div className="overlay">
      <form className="modal" onSubmit={(e) => { e.preventDefault(); setConfig(cfg); onClose() }}>
        <h2>{invited ? 'Ласкаво просимо до кампанії!' : 'Налаштування'}</h2>
        <label>
          Ваше ім'я <small>(показується біля ваших коментарів)</small>
          <input autoFocus required value={cfg.user} onChange={(e) => set({ user: e.target.value })} />
        </label>
        {invited ? (
          <p className="hint">Вас підключено. Натисніть «Зберегти», і застосунок завантажить кампанію.</p>
        ) : (
          <details open={!isConfigured(cfg)}>
            <summary>Синхронізація з GitHub</summary>
            <label>Власник_ця репозиторію<input value={cfg.owner} onChange={(e) => set({ owner: e.target.value.trim() })} placeholder="ваш логін на GitHub" /></label>
            <label>Назва репозиторію<input value={cfg.repo} onChange={(e) => set({ repo: e.target.value.trim() })} placeholder="dnd-campaign" /></label>
            <label>Токен доступу<input type="password" value={cfg.token} onChange={(e) => set({ token: e.target.value.trim() })} placeholder="github_pat_…" /></label>
            {isConfigured(cfg) && (
              <>
                <button type="button" onClick={async () => { await navigator.clipboard.writeText(inviteLink(cfg)); setCopied(true) }}>
                  {copied ? 'Скопійовано ✓' : 'Скопіювати посилання-запрошення для друзів і подруг'}
                </button>
                <p className="hint">Будь-хто з цим посиланням може читати й змінювати кампанію. Надсилайте його лише особисто.</p>
              </>
            )}
          </details>
        )}
        <div className="row end">
          {!invited && <button type="button" onClick={onClose}>Скасувати</button>}
          <button className="primary">Зберегти</button>
        </div>
      </form>
    </div>
  )
}
