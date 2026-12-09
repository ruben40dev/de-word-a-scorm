import { AnimatePresence, motion } from 'motion/react'
import { RotateCcw, X } from 'lucide-react'

export interface UndoItem {
  id: string
  message: string
  onUndo: () => void
}

interface UndoToastProps {
  item: UndoItem | null
  onDismiss: () => void
}

export function UndoToast({ item, onDismiss }: UndoToastProps) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 w-full max-w-md flex justify-center"
    >
      <AnimatePresence>
        {item && (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto relative overflow-hidden rounded-2xl bg-[var(--ink)] text-[var(--surface-card)] px-4 py-3 shadow-lg flex items-center gap-3 w-full"
          >
            <span className="text-xs sm:text-sm font-medium flex-1 truncate">
              {item.message}
            </span>
            <button
              type="button"
              onClick={() => {
                item.onUndo()
                onDismiss()
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--moodle-btn)] text-white text-xs font-bold shrink-0 cursor-pointer hover:brightness-105"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Deshacer
            </button>
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={onDismiss}
              className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 5, ease: 'linear' }}
              style={{ transformOrigin: 'left center' }}
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--moodle)]"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
