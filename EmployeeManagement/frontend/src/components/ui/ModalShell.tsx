import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'
import { useModalEnvironment } from './useModalEnvironment'

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full'

export interface ModalShellProps {
  isOpen: boolean
  onClose: () => void
  title: ReactNode
  titleId?: string
  description?: ReactNode
  icon?: ReactNode
  size?: ModalSize
  children: ReactNode
  footer?: ReactNode
  className?: string
  overlayClassName?: string
  backdropClassName?: string
  /** Keep an existing feature dialog's markup while reusing the global modal layer. */
  customContent?: boolean
  dismissible?: boolean
  /** Optional ref populated with ModalShell's animated close trigger for footer/custom buttons. */
  closeRef?: MutableRefObject<(() => void) | null>
}

const ModalCloseContext = createContext<(() => void) | null>(null)

export function useModalClose(): (() => void) | null {
  return useContext(ModalCloseContext)
}

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  title,
  titleId,
  description,
  icon,
  size = 'md',
  children,
  footer,
  className = '',
  overlayClassName = '',
  backdropClassName = '',
  customContent = false,
  dismissible = true,
  closeRef,
}) => {
  const layerRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const closingRef = useRef(false)
  const justDismissedRef = useRef(false)
  const closeIntentRef = useRef<'dismiss' | 'prop'>('dismiss')
  const [rendered, setRendered] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const requestClose = useCallback(() => {
    if (!dismissRef.current.dismissible || closingRef.current) return
    closingRef.current = true
    closeIntentRef.current = 'dismiss'
    setIsClosing(true)
  }, [])

  const dismissRef = useRef({ onClose: requestClose, dismissible })
  useEffect(() => {
    dismissRef.current = { onClose: requestClose, dismissible }
  }, [requestClose, dismissible])

  useEffect(() => {
    if (!closeRef) return
    closeRef.current = requestClose
    return () => {
      if (closeRef.current === requestClose) closeRef.current = null
    }
  }, [closeRef, requestClose])

  useEffect(() => {
    if (isOpen) {
      justDismissedRef.current = false
      closingRef.current = false
      setRendered(true)
      setIsClosing(false)
      return
    }
    if (!rendered) return
    if (justDismissedRef.current) {
      justDismissedRef.current = false
      closingRef.current = false
      setIsClosing(false)
      setRendered(false)
      return
    }
    closingRef.current = true
    closeIntentRef.current = 'prop'
    setIsClosing(true)
  }, [isOpen, rendered])

  useEffect(() => {
    if (!isClosing) return
    let cancelled = false
    let fallbackTimer: number | undefined
    let frameId: number | undefined

    const finish = () => {
      if (cancelled) return
      closingRef.current = false
      if (closeIntentRef.current === 'dismiss') {
        justDismissedRef.current = true
        onCloseRef.current()
        setIsClosing(false)
      } else {
        setIsClosing(false)
        setRendered(false)
      }
    }

    frameId = window.requestAnimationFrame(() => {
      if (cancelled) return
      const layer = layerRef.current
      const animations =
        layer && typeof layer.getAnimations === 'function'
          ? layer.getAnimations({ subtree: true })
          : []
      if (animations.length > 0) {
        void Promise.race([
          Promise.allSettled(animations.map(animation => animation.finished)),
          new Promise<void>(resolve => {
            fallbackTimer = window.setTimeout(resolve, 260)
          }),
        ]).then(finish)
      } else {
        fallbackTimer = window.setTimeout(finish, 180)
      }
    })

    return () => {
      cancelled = true
      if (frameId !== undefined) window.cancelAnimationFrame(frameId)
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
    }
  }, [isClosing])

  const dismiss = () => { if (dismissRef.current.dismissible) dismissRef.current.onClose() }
  useModalEnvironment(isOpen, layerRef, dismissRef)

  if (!rendered) return null

  return createPortal(
    <ModalCloseContext.Provider value={requestClose}>
    <div
      ref={layerRef}
      data-closing={isClosing ? '' : undefined}
      className={`tm-modal-layer ${customContent ? 'tm-modal-layer--custom' : 'flex items-center justify-center overflow-y-auto p-4 sm:p-6'} fixed inset-0 ${overlayClassName}`}
      style={{ zIndex: 'var(--tm-layer-modal)' }}
      role={customContent ? undefined : 'dialog'}
      aria-modal={customContent ? undefined : true}
      aria-labelledby={customContent ? undefined : titleId}
      tabIndex={-1}
      onMouseDown={customContent ? event => { if (event.target === event.currentTarget) dismiss() } : undefined}
    >
      {customContent ? children : <>
      {/* Backdrop */}
      <div
        className={`tm-modal-backdrop fixed inset-0 bg-black/60 backdrop-blur-[2px] ${backdropClassName}`}
        onClick={dismiss}
        aria-hidden="true"
      />

      {/* Dialog card */}
      <div
        className={`
          tm-modal-panel relative z-10 w-full rounded-xl bg-[var(--tm-surface)] border border-[var(--tm-border)]
          shadow-xl flex flex-col max-h-[90vh]
          ${sizeClasses[size]}
          ${className}
        `.trim()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[var(--tm-border)] p-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0 pr-4">
            {icon && (
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--tm-surface-elevated)] border border-[var(--tm-border)] text-[var(--tm-primary)] shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 id={titleId} className="text-base font-semibold text-[var(--tm-text-primary)] truncate">
                {title}
              </h3>
              {description && (
                <p className="mt-0.5 text-xs text-[var(--tm-text-secondary)]">
                  {description}
                </p>
              )}
            </div>
          </div>

          <IconButton
            variant="ghost"
            size="sm"
            aria-label="閉じる"
            onClick={dismiss}
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex items-center justify-end gap-3 border-t border-[var(--tm-border)] bg-[var(--tm-surface-elevated)] p-4 sm:px-6 rounded-b-xl">
            {footer}
          </div>
        )}
      </div>
      </>}
    </div>
    </ModalCloseContext.Provider>,
    document.body,
  )
}

export default ModalShell
