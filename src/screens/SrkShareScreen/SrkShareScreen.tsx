import React from 'react';
import {
  Alert,
  DeviceEventEmitter,
  NativeModules,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  Button,
  Card,
  Checkbox,
  ProgressBar,
  SegmentedButtons,
  Text,
  TextInput,
} from 'react-native-paper';
import {observer} from 'mobx-react';
import * as RNFS from '@dr.pogodin/react-native-fs';

import {modelStore} from '../../store';
import {useTheme} from '../../hooks';

/**
 * SRK Share Models — send a downloaded model to another phone over Wi-Fi or
 * a mobile hotspot, without using internet data.
 */
const {SrkShare} = NativeModules as {SrkShare: any};

interface RemoteFile {
  id: number;
  name: string;
  file: string;
  size: number;
}

const gb = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(2)} GB`
    : `${(bytes / 1e6).toFixed(0)} MB`;

const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_');

export const SrkShareScreen: React.FC = observer(() => {
  const theme = useTheme();
  const [mode, setMode] = React.useState<'send' | 'receive'>('send');

  // --- Send ---
  const downloaded = modelStore.models.filter(m => m.isDownloaded);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [serving, setServing] = React.useState<{
    ip: string;
    pin: string;
  } | null>(null);

  const startSharing = async () => {
    const chosen = downloaded.filter(m => selected[m.id]);
    if (chosen.length === 0) {
      Alert.alert('Choose a model', 'Tick at least one model to share.');
      return;
    }
    try {
      const items: {name: string; path: string}[] = [];
      for (const m of chosen) {
        items.push({name: m.name, path: await modelStore.getModelFullPath(m)});
      }
      const res = await SrkShare.startServer(items);
      setServing({ip: res.ip, pin: res.pin});
    } catch (e: any) {
      Alert.alert('Could not start sharing', String(e?.message ?? e));
    }
  };

  const stopSharing = async () => {
    await SrkShare.stopServer();
    setServing(null);
  };

  React.useEffect(() => {
    return () => {
      SrkShare?.stopServer?.();
    };
  }, []);

  // --- Receive ---
  const [host, setHost] = React.useState('');
  const [pin, setPin] = React.useState('');
  const [remote, setRemote] = React.useState<RemoteFile[] | null>(null);
  const [busyId, setBusyId] = React.useState<number | null>(null);
  const [progress, setProgress] = React.useState(0);

  React.useEffect(() => {
    const sub = DeviceEventEmitter.addListener('SrkShareProgress', e => {
      if (e.total > 0) {
        setProgress(e.received / e.total);
      }
    });
    return () => sub.remove();
  }, []);

  const connect = async () => {
    try {
      const json = await SrkShare.listRemote(host.trim(), pin.trim());
      setRemote(JSON.parse(json));
    } catch (e: any) {
      Alert.alert('Could not connect', String(e?.message ?? e));
    }
  };

  const receive = async (f: RemoteFile) => {
    const dir = `${RNFS.DocumentDirectoryPath}/models/local`;
    const dest = `${dir}/${safeName(f.file)}`;
    try {
      const free = (await RNFS.getFSInfo()).freeSpace;
      if (free < f.size * 1.05) {
        Alert.alert('Not enough space', `Need ${gb(f.size)} free.`);
        return;
      }
      if (await RNFS.exists(dest)) {
        Alert.alert('Already on this phone', f.name);
        return;
      }
      setBusyId(f.id);
      setProgress(0);
      const saved = await SrkShare.download(
        host.trim(),
        pin.trim(),
        f.id,
        dest,
      );
      await modelStore.addLocalModel(saved);
      Alert.alert('Model received', `${f.name} is ready in Models.`);
    } catch (e: any) {
      Alert.alert('Transfer failed', String(e?.message ?? e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScrollView
      style={{backgroundColor: theme.colors.background}}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled">
      <Text variant="bodyLarge" style={styles.intro}>
        Share AI models between phones with no internet. Connect both phones to
        the same Wi-Fi, or turn on hotspot on one phone and join it from the
        other.
      </Text>
      <SegmentedButtons
        value={mode}
        onValueChange={v => setMode(v as 'send' | 'receive')}
        buttons={[
          {value: 'send', label: 'Send', icon: 'upload'},
          {value: 'receive', label: 'Receive', icon: 'download'},
        ]}
        style={styles.segment}
      />

      {mode === 'send' && (
        <Card style={styles.card}>
          <Card.Content>
            {serving ? (
              <View style={styles.center}>
                <Text variant="titleMedium">On the other phone enter:</Text>
                <Text style={styles.big}>{serving.ip}</Text>
                <Text variant="titleMedium">PIN</Text>
                <Text style={styles.big}>{serving.pin}</Text>
                <Text variant="bodyMedium" style={styles.note}>
                  Keep this screen open until the transfer finishes.
                </Text>
                <Button mode="contained" onPress={stopSharing}>
                  Stop sharing
                </Button>
              </View>
            ) : downloaded.length === 0 ? (
              <Text variant="bodyLarge">
                No downloaded models yet. Download one in Models first.
              </Text>
            ) : (
              <>
                <Text variant="titleMedium">Choose models to send</Text>
                {downloaded.map(m => (
                  <Checkbox.Item
                    key={m.id}
                    label={`${m.name}  (${gb(m.size ?? 0)})`}
                    status={selected[m.id] ? 'checked' : 'unchecked'}
                    onPress={() => setSelected(s => ({...s, [m.id]: !s[m.id]}))}
                  />
                ))}
                <Button
                  mode="contained"
                  icon="wifi"
                  onPress={startSharing}
                  style={styles.button}>
                  Start sharing
                </Button>
              </>
            )}
          </Card.Content>
        </Card>
      )}

      {mode === 'receive' && (
        <Card style={styles.card}>
          <Card.Content>
            <TextInput
              mode="outlined"
              label="Sender address (e.g. 192.168.1.5)"
              value={host}
              onChangeText={setHost}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
            />
            <TextInput
              mode="outlined"
              label="PIN"
              value={pin}
              onChangeText={setPin}
              keyboardType="number-pad"
              style={styles.input}
            />
            <Button
              mode="contained"
              onPress={connect}
              disabled={!host || pin.length < 6}
              style={styles.button}>
              Connect
            </Button>
            {remote?.map(f => (
              <View key={f.id} style={styles.row}>
                <View style={styles.flex}>
                  <Text variant="titleSmall">{f.name}</Text>
                  <Text variant="bodySmall">{gb(f.size)}</Text>
                  {busyId === f.id && (
                    <ProgressBar progress={progress} style={styles.progress} />
                  )}
                </View>
                {busyId === f.id ? (
                  <Button onPress={() => SrkShare.cancel()}>Cancel</Button>
                ) : (
                  <Button
                    mode="outlined"
                    disabled={busyId !== null}
                    onPress={() => receive(f)}>
                    Receive
                  </Button>
                )}
              </View>
            ))}
          </Card.Content>
        </Card>
      )}
      <Text variant="bodySmall" style={styles.note}>
        Vision models also need their image file (mmproj); download that part
        again from Models on the receiving phone.
      </Text>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  container: {padding: 16, paddingBottom: 48},
  intro: {marginBottom: 12},
  segment: {marginBottom: 12},
  card: {marginBottom: 12},
  center: {alignItems: 'center', gap: 6},
  big: {fontSize: 34, fontWeight: '800', letterSpacing: 2, marginBottom: 8},
  note: {marginVertical: 10, textAlign: 'center'},
  button: {marginTop: 12},
  input: {marginTop: 8},
  row: {flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 8},
  flex: {flex: 1},
  progress: {marginTop: 6},
});
