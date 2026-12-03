import React from 'react';
import {Alert, View} from 'react-native';
import {Card, Switch, Text} from 'react-native-paper';
import {observer} from 'mobx-react-lite';

import {appLockStore} from '../../services/srk/appLock';

/** SRK Private Vault: fingerprint / PIN lock for the whole app. */
export const SrkVaultCard: React.FC = observer(() => {
  const [busy, setBusy] = React.useState(false);
  const toggle = async (value: boolean) => {
    setBusy(true);
    try {
      const ok = value
        ? await appLockStore.enable()
        : await appLockStore.disable();
      if (!ok && value) {
        Alert.alert(
          'Could not turn on lock',
          'Set up a fingerprint or screen lock in your phone settings first.',
        );
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={{marginBottom: 16}}>
      <Card.Content>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
          <View style={{flex: 1, paddingRight: 12}}>
            <Text variant="titleMedium">Private Vault (app lock)</Text>
            <Text variant="bodyMedium">
              Ask for fingerprint or PIN every time SRK Local AI is opened.
              Useful when you keep patient notes.
            </Text>
          </View>
          <Switch
            value={appLockStore.enabled}
            disabled={busy}
            onValueChange={toggle}
            testID="srk-vault-switch"
          />
        </View>
      </Card.Content>
    </Card>
  );
});
