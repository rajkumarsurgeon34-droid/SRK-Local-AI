import React from 'react';
import {Alert, AppState} from 'react-native';

import {deepLinkStore} from '../../store/DeepLinkStore';
import {readSharedContent} from '../../services/srk/documentText';

/**
 * Listens for text / PDFs / Word files / photos shared to SRK Local AI from
 * other apps and puts them into the chat box, ready to ask about.
 */
export const SrkShareReceiver: React.FC = () => {
  React.useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy) {
        return;
      }
      busy = true;
      try {
        const message = await readSharedContent();
        if (message) {
          deepLinkStore.setPendingMessage(message);
        }
      } catch (e: any) {
        Alert.alert('Could not open shared item', String(e?.message ?? e));
      } finally {
        busy = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        check();
      }
    });
    return () => sub.remove();
  }, []);
  return null;
};
