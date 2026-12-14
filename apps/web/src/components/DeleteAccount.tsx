/**
 * App Store 5.1.1(v): delete the account from inside the app. Typing DELETE is the confirmation,
 * because this cannot be undone.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { Trash2, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { Button, inputClass } from './ui/button';
import { cn } from '@/lib/utils';

export function DeleteAccountButton({ onRail = false }: { onRail?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          onRail
            ? 'mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-white/85 hover:bg-white/10'
            : 'flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface text-sm font-semibold text-red-700'
        }
      >
        <Trash2 className="size-4" aria-hidden /> Delete account
      </button>
      <DeleteAccountDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { deleteAccount } = useAuth();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const ready = typed.trim() === 'DELETE';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      navigate('/welcome', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t delete the account. Try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-surface p-6 shadow-2xl">
          <div className="flex items-start justify-between">
            <Dialog.Title className="text-lg font-semibold">Delete your account?</Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-muted hover:bg-cream" aria-label="Close">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4">
            <Dialog.Description className="text-sm text-espresso">
              This can’t be undone. FreeRoom will:
            </Dialog.Description>
            <ul className="list-disc space-y-1 pl-5 text-sm text-espresso">
              <li>cancel your upcoming reservations and free the rooms,</li>
              <li>withdraw or decline your open room requests,</li>
              <li>delete your profile, contact details, University ID record and notifications,</li>
              <li>delete your sign-in account.</li>
            </ul>
            <p className="text-sm text-muted">
              Past bookings stay in other people’s history without your name.
            </p>
            <div>
              <label htmlFor={inputId} className="block text-sm font-semibold">
                Type DELETE to confirm
              </label>
              <input
                id={inputId}
                className={cn(inputClass, 'mt-1')}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                Keep my account
              </Button>
              <Button
                type="submit"
                className="flex-1 bg-red-700 hover:bg-red-800"
                disabled={!ready || busy}
              >
                {busy ? 'Deleting…' : 'Delete forever'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
