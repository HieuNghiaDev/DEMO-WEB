import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Download, ExternalLink, History, Info, MoreHorizontal, Pencil, RotateCcw, Trash2, Upload } from 'lucide-react'
import { IconButton } from '../../components/ui'
import { safeDriveUrl, type DriveAction, type DriveItem } from './api'

export default function DriveItemActions({item, trashed, disabled, onDetail, onAction, onDownload, onHistory}: {
  item: DriveItem; trashed: boolean; disabled: boolean
  onDetail?: (item: DriveItem) => void
  onAction: (action: DriveAction, item: DriveItem, editText?: boolean) => void
  onDownload: (item: DriveItem) => void
  onHistory: (item: DriveItem) => void
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{left:number;top:number} | null>(null)
  const url = safeDriveUrl(item.url)
  const binary = !item.is_folder && !item.mimeType.startsWith('application/vnd.google-apps.')
  const close = (restoreFocus = false) => { setPosition(null); if (restoreFocus) trigger.current?.focus() }

  useEffect(() => {
    if (!position) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setPosition(null)
    }
    const dismiss = (event: Event) => { if (!menu.current?.contains(event.target as Node)) setPosition(null) }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [position])

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const entries = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const current = entries.indexOf(document.activeElement as HTMLElement)
    if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault()
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length-1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length
      entries[index]?.focus()
    }
    if (event.key === 'Escape' || event.key === 'Tab') { if (event.key === 'Escape') event.preventDefault(); close(true) }
  }
  const entries: {label:string;icon:ReactNode;run?:()=>void;href?:string;danger?:boolean}[] = []
  if (item.is_folder && onDetail) entries.push({label:'詳細',icon:<Info size={15}/>,run:()=>onDetail(item)})
  if (url) entries.push({label:'Driveで開く',icon:<ExternalLink size={15}/>,href:url})
  entries.push({label:'操作履歴',icon:<History size={15}/>,run:()=>onHistory(item)})
  if (!trashed && item.can_download) entries.push({label:'ダウンロード',icon:<Download size={15}/>,run:()=>onDownload(item)})
  if (trashed) {
    if (item.can_edit) entries.push({label:'復元',icon:<RotateCcw size={15}/>,run:()=>onAction('restore',item)})
  } else {
    if (item.can_rename) entries.push({label:'名前を変更',icon:<Pencil size={15}/>,run:()=>onAction('rename',item)})
    if (item.can_edit) entries.push({label:'説明を編集',icon:<Pencil size={15}/>,run:()=>onAction('describe',item)})
    if (item.can_edit && binary) entries.push({label:'ファイルを差し替え',icon:<Upload size={15}/>,run:()=>onAction('replace',item)})
    if (item.can_edit && binary && /\.(txt|csv|json)$/i.test(item.name) && Number(item.size??0)<=1048576) entries.push({label:'内容を編集',icon:<Pencil size={15}/>,run:()=>onAction('replace',item,true)})
    if (item.can_trash) entries.push({label:'ゴミ箱へ移動',icon:<Trash2 size={15}/>,danger:true,run:()=>onAction('trash',item)})
  }
  return <div className="drive-v2-item-actions" data-row-actions>
    <IconButton type="button" ref={trigger} variant="outline" size="md" disabled={disabled} aria-label={`${item.name}の操作`}
      aria-haspopup="menu" aria-expanded={Boolean(position)} aria-controls={position ? id : undefined}
      onClick={() => {
        if (position) return close(true)
        const rect = trigger.current!.getBoundingClientRect()
        const rowHeight = window.matchMedia?.('(pointer: coarse)').matches ? 44 : 38
        const height = Math.min(entries.length * rowHeight + 14, window.innerHeight - 16)
        setPosition({left:Math.max(8,Math.min(rect.right - 216, window.innerWidth - 224)),top:rect.bottom + height + 6 > window.innerHeight ? Math.max(8,rect.top-height-6) : rect.bottom+6})
      }}><MoreHorizontal size={17} /></IconButton>
    {position && createPortal(<div id={id} ref={menu} role="menu" data-row-actions aria-label={`${item.name}の操作メニュー`}
      className="drive-v2-action-menu" style={position} onKeyDown={keyboard}>
      {entries.map(entry => entry.href
        ? <a key={entry.label} href={entry.href} target="_blank" rel="noopener noreferrer" role="menuitem" tabIndex={-1} onClick={() => close(true)}>{entry.icon}<span>{entry.label}</span></a>
        : <button key={entry.label} type="button" role="menuitem" tabIndex={-1} className={entry.danger ? 'is-danger' : undefined}
            onClick={() => {setPosition(null);trigger.current?.focus();entry.run?.()}}>{entry.icon}<span>{entry.label}</span></button>)}
    </div>,document.body)}
  </div>
}
