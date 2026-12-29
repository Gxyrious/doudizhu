import { useEffect, useState } from 'react'

export function useSeconds(deadline: number, offset: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [])
  return Math.max(0, Math.ceil((deadline - now - offset) / 1000))
}
