import React from 'react';
import {
  Alert,
  NativeModules,
  PermissionsAndroid,
  Platform,
  View,
} from 'react-native';
import {Card, Chip, Switch, Text} from 'react-native-paper';

/** SRK: daily study reminder that opens the app (works offline). */
const {SrkReminder} = NativeModules as {SrkReminder?: any};

const TIMES: {label: string; h: number; m: number}[] = [
  {label: '6:00 AM', h: 6, m: 0},
  {label: '7:00 AM', h: 7, m: 0},
  {label: '8:00 AM', h: 8, m: 0},
  {label: '6:00 PM', h: 18, m: 0},
  {label: '9:00 PM', h: 21, m: 0},
];

export const SrkReminderCard: React.FC = () => {
  const [enabled, setEnabled] = React.useState(false);
  const [time, setTime] = React.useState({h: 7, m: 0});

  React.useEffect(() => {
    SrkReminder?.get().then((r: any) => {
      setEnabled(r.enabled);
      setTime({h: r.hour, m: r.minute});
    });
  }, []);

  if (!SrkReminder) {
    return null;
  }

  const save = async (on: boolean, h: number, m: number) => {
    if (on && Platform.OS === 'android' && Platform.Version >= 33) {
      const res = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      if (res !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert(
          'Notifications are off',
          'Allow notifications for SRK Local AI to get study reminders.',
        );
        return;
      }
    }
    await SrkReminder.set(on, h, m);
    setEnabled(on);
    setTime({h, m});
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
            <Text variant="titleMedium">Daily study reminder</Text>
            <Text variant="bodyMedium">
              A daily nudge to open Exam Coach for your plan and quiz.
            </Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={v => save(v, time.h, time.m)}
          />
        </View>
        {enabled && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
              marginTop: 12,
            }}>
            {TIMES.map(t => (
              <Chip
                key={t.label}
                selected={t.h === time.h && t.m === time.m}
                onPress={() => save(true, t.h, t.m)}>
                {t.label}
              </Chip>
            ))}
          </View>
        )}
      </Card.Content>
    </Card>
  );
};
