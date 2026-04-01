export const formatRelativeDate = (value?: string | null): string => {
  if (!value) {
    return 'Not started'
  }

  const date = new Date(value)
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

export const formatDuration = (durationMs?: number): string => {
  if (!durationMs) {
    return '0m'
  }

  const minutes = Math.max(1, Math.round(durationMs / 60000))
  return `${minutes}m`
}
