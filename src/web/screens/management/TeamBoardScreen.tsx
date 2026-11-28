import { FieldLayout } from './layouts'
import { TeamBoardView } from './TeamBoardView'
import { useJobChange } from './useJobChange'

/** Team board (PMApp-Team): what nobody has taken yet, who has what, what is with partners. */
export function TeamBoardScreen() {
  const changer = useJobChange()
  return (
    <FieldLayout>
      <TeamBoardView changer={changer} />
    </FieldLayout>
  )
}
