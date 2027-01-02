// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { LanguagePicker } from '@/components/LanguagePicker'
import { DirectoryPager } from '@/components/DirectoryPager'
import { initLanguage, locale, setLanguage, translate } from './index'

it('switches existing controls in place without rewriting share links or preferences', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-TW')
  history.replaceState(null, '', '/r/local/files.jsonl?row=7&field=Name')
  const link = location.href
  localStorage.setItem('gridSize', 'Medium')
  initLanguage()
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(() => root.render(<><LanguagePicker /><DirectoryPager page={1} total={null} count={12}
    hasNext loading={false} failed={false} onGoto={vi.fn()} /></>))
  expect(translate('Select all {0} on this page', 5)).toBe('全选本页 5 个文件')
  expect(translate('Upload {0} file{1}', 2, 's')).toBe('上传 2 个文件')
  expect(translate('Failed to load {0} metadata', translate('folder'))).toBe('无法加载文件夹元数据')
  expect(translate('Searching…')).toBe('正在搜索…')
  const picker = host.querySelector('select')!
  expect(host.textContent).toContain('还有下一页')
  expect(document.documentElement.lang).toBe('zh-CN')
  expect(translate('Deleted {0}', 'Name $& {0}')).toBe('已删除 Name $& {0}')
  await act(() => {
    picker.value = 'en'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.querySelector('select')).toBe(picker)
  expect(host.textContent).toContain('More available')
  expect(localStorage.getItem('omni.ui.language')).toBe('en')
  expect(localStorage.getItem('gridSize')).toBe('Medium')
  expect(location.href).toBe(link)
  await act(() => root.unmount())
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
  setLanguage('auto')
  expect(locale()).toBe('zh-CN')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
