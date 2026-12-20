// Message emails: the first message in a chat is emailed right away, then that person gets no more emails for the same chat
// for an hour, so a back-and-forth doesn't fill their inbox. The time of the last email is kept on the conversation
// (conversations.guest_emailed_at / cook_emailed_at).
export const MESSAGE_EMAIL_GAP_MS = 60 * 60 * 1000;

export function messageEmailDue(lastEmailedAt: string | null, now: Date): boolean {
    if (!lastEmailedAt) return true;
    const last = new Date(lastEmailedAt).getTime();
    if (isNaN(last)) return true;
    return now.getTime() - last >= MESSAGE_EMAIL_GAP_MS;
}
