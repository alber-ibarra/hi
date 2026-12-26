import { useContext } from "preact/hooks";
import type { Account } from "../../shared/types";
import { Tones } from "../tones";

export function Avatar({ account, size }: { account: Account; size?: "large" }) {
  const tones = useContext(Tones);
  return (
    <span class={size ? `avatar ${size}` : "avatar"} style={{ "--tone": tones[account.id] }} aria-hidden="true">
      {account.username.charAt(0).toUpperCase()}
      {account.picture && (
        <img src={account.picture} alt="" referrerpolicy="no-referrer" onError={(event) => event.currentTarget.remove()} />
      )}
    </span>
  );
}
