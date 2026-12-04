import { Btn, Card, ErrorText, Screen, T } from '@/components/ui'
import { useSession } from '@/lib/session'

export default function NotMember() {
  const { session, error, recheck, signOut } = useSession()
  return (
    <Screen>
      <Card title="We couldn't find your membership">
        <ErrorText error={error} />
        <T>You're signed in as {session?.user.email}, but no member at the gym has that email yet.</T>
        <T mute>Ask the front desk to add this email to your membership, then tap Try again. Staff should use the AlphaLand portal instead of this app.</T>
        <Btn label="Try again" kind="primary" onPress={recheck} />
        <Btn label="Sign out" kind="ghost" onPress={signOut} />
      </Card>
    </Screen>
  )
}
