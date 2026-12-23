import { Redirect, useLocalSearchParams } from 'expo-router';

import { NoteEditScreen } from '@/features/notes/NoteEditScreen';
import { parseId, routes } from '@/routes';

/** STARTER demo: edit a note. A bad id goes home, never a blank page. */
export default function NoteRoute() {
  const id = parseId(useLocalSearchParams<{ id: string }>().id);
  if (id == null) return <Redirect href={routes.home()} />;
  return <NoteEditScreen key={id} id={id} />;
}
