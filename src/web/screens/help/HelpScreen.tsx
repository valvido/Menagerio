import { askForHelp, useSession } from '../../session'
import { voice } from '../../voice'
import { HelpView } from './HelpView'

/**
 * "Can't get in?" from the sign-in page: wires the live session, help API and
 * Gradium voice adapter into HelpView.
 */
export function HelpScreen() {
  const { loading, session } = useSession()
  return <HelpView loading={loading} session={session} voice={voice} askForHelp={askForHelp} />
}
