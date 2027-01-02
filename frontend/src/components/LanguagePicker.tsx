import { Languages } from 'lucide-react'
import { preferences, setLanguage, usePreference, useTr } from '@/i18n'

export function LanguagePicker() {
  const tr = useTr()
  const value = usePreference()
  const labels = { auto: tr('Follow browser'), en: 'English', 'zh-CN': '简体中文' }
  return (
    <label className="relative grid size-8 shrink-0 place-items-center rounded-md hover:bg-accent focus-within:ring-2 focus-within:ring-ring" title={tr('Language')}>
      <Languages className="size-4" aria-hidden />
      <select
        className="absolute inset-0 w-full cursor-pointer opacity-0"
        aria-label={tr('Language')}
        value={value}
        onChange={e => setLanguage(preferences[e.target.selectedIndex])}
      >
        {preferences.map(id => <option key={id} value={id}>{labels[id]}</option>)}
      </select>
    </label>
  )
}
