import React from 'react';
import {View} from 'react-native';
import {Button, Card, Menu, Switch, Text} from 'react-native-paper';
import {observer} from 'mobx-react';

import {smartModelStore} from '../../services/srk/smartModel';

/** SRK: Smart model switch settings. */
const ModelPicker: React.FC<{
  label: string;
  hint: string;
  selectedId: string | null;
  currentName?: string;
  onSelect: (id: string | null) => void;
}> = observer(({label, hint, selectedId, currentName, onSelect}) => {
  const [open, setOpen] = React.useState(false);
  return (
    <View style={{marginTop: 12}}>
      <Text variant="titleSmall">{label}</Text>
      <Menu
        visible={open}
        onDismiss={() => setOpen(false)}
        anchor={
          <Button
            mode="outlined"
            onPress={() => setOpen(true)}
            contentStyle={{justifyContent: 'flex-start'}}>
            {(selectedId ? '' : 'Auto: ') + (currentName ?? 'none')}
          </Button>
        }>
        <Menu.Item
          title={`Auto (${hint})`}
          onPress={() => {
            onSelect(null);
            setOpen(false);
          }}
        />
        {smartModelStore.textModels.map(m => (
          <Menu.Item
            key={m.id}
            title={m.name}
            onPress={() => {
              onSelect(m.id);
              setOpen(false);
            }}
          />
        ))}
      </Menu>
    </View>
  );
});

export const SrkSmartModelCard: React.FC = observer(() => {
  const count = smartModelStore.textModels.length;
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
            <Text variant="titleMedium">Smart model switch</Text>
            <Text variant="bodyMedium">
              Quick questions use the Fast model, hard questions and Pals use
              the Smart model, and photos use a vision model, automatically.
            </Text>
          </View>
          <Switch
            value={smartModelStore.enabled}
            onValueChange={v => smartModelStore.setEnabled(v)}
            testID="srk-smart-switch"
          />
        </View>
        {smartModelStore.enabled && count < 2 && (
          <Text variant="bodyMedium" style={{marginTop: 10}}>
            Download at least 2 models (e.g. Gemma 3 1B and Qwen3.5 4B) to use
            this.
          </Text>
        )}
        {smartModelStore.enabled && count >= 2 && (
          <>
            <ModelPicker
              label="Fast model (simple questions)"
              hint="smallest"
              selectedId={smartModelStore.fastModelId}
              currentName={smartModelStore.fastModel?.name}
              onSelect={id => smartModelStore.setFast(id)}
            />
            <ModelPicker
              label="Smart model (hard questions)"
              hint="largest"
              selectedId={smartModelStore.smartModelId}
              currentName={smartModelStore.smartModel?.name}
              onSelect={id => smartModelStore.setSmart(id)}
            />
            <Text variant="bodySmall" style={{marginTop: 10}}>
              Vision model:{' '}
              {smartModelStore.visionModel?.name ?? 'none downloaded'}.
              Switching takes a few seconds while the new model loads.
            </Text>
          </>
        )}
      </Card.Content>
    </Card>
  );
});
