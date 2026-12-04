import React from 'react';
import { useAppStore } from '@/lib/store';
import PostDishForm from '@/components/PostDishForm';
import MessagesInbox from '@/components/MessagesInbox';

// This tab is "Post" in Kitchen Mode (the post-a-dish form) and "Messages" for guests. A guest's saved dishes (the watchlist)
// open from the heart at the top of Home.
export default function CookScreen() {
  const { isCookMode } = useAppStore();
  if (isCookMode) return <PostDishForm />;
  return <MessagesInbox showBack={false} />;
}
