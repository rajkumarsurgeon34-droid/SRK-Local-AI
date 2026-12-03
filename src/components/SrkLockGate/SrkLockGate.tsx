import React from 'react';
import {AppState, StyleSheet, View} from 'react-native';
import {Button, Text} from 'react-native-paper';
import {observer} from 'mobx-react-lite';

import {appLockStore} from '../../services/srk/appLock';

/** Full-screen cover shown while the SRK Private Vault is locked. */
export const SrkLockGate: React.FC = observer(() => {
  React.useEffect(() => {
    appLockStore.init().then(() => {
      if (appLockStore.locked) {
        appLockStore.unlock();
      }
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') {
        appLockStore.lock();
      }
    });
    return () => sub.remove();
  }, []);

  if (!appLockStore.ready || !appLockStore.locked) {
    return null;
  }
  return (
    <View style={styles.cover} testID="srk-lock-gate">
      <Text style={styles.brand}>SRK</Text>
      <Text style={styles.title}>SRK Local AI is locked</Text>
      <Text style={styles.sub}>Your chats are private to this phone.</Text>
      <Button
        mode="contained"
        buttonColor="#F4B400"
        textColor="#0B2545"
        icon="fingerprint"
        style={styles.button}
        onPress={() => appLockStore.unlock()}>
        Unlock
      </Button>
    </View>
  );
});

const styles = StyleSheet.create({
  cover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0B2545',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    elevation: 9999,
    padding: 24,
  },
  brand: {color: '#F4B400', fontSize: 56, fontWeight: '800', letterSpacing: 4},
  title: {color: '#FFFFFF', fontSize: 22, fontWeight: '700', marginTop: 12},
  sub: {color: '#DCE6F2', fontSize: 16, marginTop: 8, textAlign: 'center'},
  button: {marginTop: 32, paddingHorizontal: 16},
});
