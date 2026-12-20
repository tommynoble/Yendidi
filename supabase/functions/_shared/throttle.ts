// Message emails: the first message in a chat is emailed right away, then that person gets no more emails for the same chat
// for an hour, so a back-and-forth doesn't fill their inbox. The time of the last email is kept on the conversation
// (conversations.guest_emailed_at / cook_emailed_at).
export const MESSAGE_EMAIL_GAP_MS = 60 * 60 * 1000;

// Claims the right to send one email, in a single conditional update: it stamps the column only if it is empty or more than
// an hour old, and only the call that actually changed the row gets true. Messages sent together therefore send one email,
// and any database error (for example the columns not added yet) means no email rather than an email for every message.
export async function claimMessageEmail(
    db: { from(table: string): any },
    conversationId: string,
    column: 'guest_emailed_at' | 'cook_emailed_at',
    now: Date,
): Promise<boolean> {
    const cutoff = new Date(now.getTime() - MESSAGE_EMAIL_GAP_MS).toISOString();
    const { data, error } = await db
        .from('conversations')
        .update({ [column]: now.toISOString() })
        .eq('id', conversationId)
        .or(`${column}.is.null,${column}.lt."${cutoff}"`)
        .select('id');
    if (error) {
        console.error(`message email: could not claim ${column} on ${conversationId}: ${error.message || JSON.stringify(error)}`);
        return false;
    }
    return Array.isArray(data) && data.length > 0;
}
