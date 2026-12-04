import { supabase } from '@/lib/supabase';

export type ContentKind = 'listing' | 'review';
export type ContentReason = 'spam_or_scam' | 'inappropriate' | 'misleading' | 'unsafe' | 'harassment' | 'other';

export const CONTENT_REPORT_REASONS: { key: ContentReason; label: string }[] = [
    { key: 'spam_or_scam', label: 'Spam or a scam' },
    { key: 'inappropriate', label: 'Offensive or inappropriate' },
    { key: 'misleading', label: 'Misleading or wrong information' },
    { key: 'unsafe', label: 'Unsafe or against food safety rules' },
    { key: 'harassment', label: 'Harassment or abuse' },
    { key: 'other', label: 'Something else' },
];

// Files a report for a listing or a review. You read them in the Supabase table editor (content_reports).
export async function reportContent(args: { me: string; kind: ContentKind; targetId: string; reportedUserId?: string | null; reason: ContentReason }) {
    const { error } = await supabase.from('content_reports').insert({
        reporter_id: args.me,
        target_type: args.kind,
        target_id: args.targetId,
        reported_user_id: args.reportedUserId && args.reportedUserId !== args.me ? args.reportedUserId : null,
        reason: args.reason,
    });
    if (error) throw error;
}
