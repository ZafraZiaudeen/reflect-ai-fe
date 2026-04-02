import type { ModelOption } from '../types/mirror'

interface ModelSelectorProps {
  models: ModelOption[]
  selectedModelId: string | null
  onSelect: (modelId: string) => void
}

export function ModelSelector({
  models,
  selectedModelId,
  onSelect,
}: ModelSelectorProps) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {models.map((model) => {
        const isActive = model.id === selectedModelId

        return (
          <button
            key={model.id}
            type="button"
            onClick={() => onSelect(model.id)}
            className={`rounded-[1.6rem] border px-5 py-4 text-left transition ${
              isActive
                ? 'border-[rgba(107,134,151,0.3)] bg-[rgba(178,172,136,0.18)] shadow-[0_12px_24px_rgba(98,85,56,0.08)]'
                : 'border-[var(--panel-border)] bg-[rgba(255,251,242,0.62)] hover:border-[rgba(107,134,151,0.24)] hover:bg-[rgba(255,251,242,0.84)]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">{model.provider}</p>
                <h3 className="mt-1 text-lg font-semibold text-[var(--text)]">{model.label}</h3>
              </div>
              <span className="rounded-full border border-[var(--panel-border)] px-3 py-1 text-xs text-[var(--muted)]">
                {model.latency}
              </span>
            </div>
            <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{model.description}</p>
          </button>
        )
      })}
    </div>
  )
}
