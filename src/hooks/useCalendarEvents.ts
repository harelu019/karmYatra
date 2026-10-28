import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { db } from '@/lib/firebase';

export interface CalendarEvent {
  id: string;
  title: string;
  dateId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  createdAt: string;
}

export type NewCalendarEvent = Omit<CalendarEvent, 'id' | 'createdAt'>;

export function useCalendarEvents() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) { setEvents([]); setLoading(false); return; }
    setLoading(true);
    return onSnapshot(collection(db, 'users', uid, 'calendarEvents'), (snapshot) => {
      setEvents(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as CalendarEvent)));
      setLoading(false);
    }, () => setLoading(false));
  }, [uid]);

  const addEvent = async (input: NewCalendarEvent) => {
    if (!uid) throw new Error('Sign in to add an event');
    await addDoc(collection(db, 'users', uid, 'calendarEvents'), { ...input, createdAt: new Date().toISOString() });
  };
  const editEvent = async (id: string, changes: Partial<NewCalendarEvent>) => {
    if (!uid) throw new Error('Sign in to edit an event');
    await updateDoc(doc(db, 'users', uid, 'calendarEvents', id), changes);
  };
  const removeEvent = async (id: string) => {
    if (!uid) throw new Error('Sign in to delete an event');
    await deleteDoc(doc(db, 'users', uid, 'calendarEvents', id));
  };

  return { events, loading, addEvent, editEvent, removeEvent };
}
