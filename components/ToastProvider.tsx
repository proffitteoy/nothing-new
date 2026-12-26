"use client"

import {
  createContext,
  useEffect,
  useContext,
  useCallback,
  useMemo,
  useState,
  ReactNode,
} from "react"
import { motion, AnimatePresence, useReducedMotion } from "framer-motion"

// 定义全局可以调用的方法
interface ToastContextType {
  showToast: (text: string, type?: "success" | "warning" | "error" | "info") => void
}

const ToastContext = createContext<ToastContextType | null>(null)

// 1. 导出 Provider 组件（注意这里是 export function，没有 default）
export function ToastProvider({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion()
  const [toastMsg, setToastMsg] = useState<{
    text: string
    type: "success" | "warning" | "error" | "info"
  } | null>(null)

  useEffect(() => {
    if (!toastMsg) return
    const timer = setTimeout(() => setToastMsg(null), 3000)
    return () => clearTimeout(timer)
  }, [toastMsg])

  const showToast = useCallback(
    (text: string, type: "success" | "warning" | "error" | "info" = "success") => {
      setToastMsg(text ? { text, type } : null)
    },
    [],
  )
  const value = useMemo(() => ({ showToast }), [showToast])
  return (
    <ToastContext.Provider value={value}>
      <div role="status" aria-atomic="true">
        <AnimatePresence>
          {toastMsg && (
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -50, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -50, scale: 0.9 }}
              className={`pointer-events-none fixed w-max max-w-[calc(100vw-2rem)] top-20 left-1/2 -translate-x-1/2 z-[9999] px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 backdrop-blur-xl border
              ${toastMsg.type === "success" ? "bg-[var(--status-success-bg)] border-[var(--status-success-fg)] text-[var(--status-success-fg)]" : ""}
              ${toastMsg.type === "warning" ? "bg-[var(--status-warning-bg)] border-[var(--status-warning-fg)] text-[var(--status-warning-fg)]" : ""}
              ${toastMsg.type === "error" ? "bg-[var(--status-error-bg)] border-[var(--status-error-fg)] text-[var(--status-error-fg)]" : ""}
              ${toastMsg.type === "info" ? "bg-[var(--status-info-bg)] border-[var(--status-info-fg)] text-[var(--status-info-fg)]" : ""}
            `}
            >
              <span className="min-w-0 wrap-anywhere font-bold text-sm">{toastMsg.text}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {children}
    </ToastContext.Provider>
  )
}

// 2. 导出魔法钩子，让 ProfileCard 可以调用
export const useToast = () => {
  const context = useContext(ToastContext)
  if (!context) throw new Error("useToast 必须在 ToastProvider 内部使用")
  return context
}
