import { UserRound, Spade, Heart, Club, Diamond, Star } from 'lucide-react'

const icons = [UserRound, Spade, Heart, Club, Diamond, Star]
export function Avatar({ id }: { id: number }) {
  const Icon = icons[id] ?? UserRound
  return (
    <span aria-hidden className={'avatar avatar-' + id}>
      <Icon fill={id ? 'currentColor' : 'none'} />
    </span>
  )
}
