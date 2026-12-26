import React, { useRef, useState } from 'react';
import { registerRootComponent } from 'expo';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DeviceRail, DraftToolbar } from '../../src/DraftToolbar';

// This entry mounts the production components with synthetic device rows and
// instrumented callbacks. It does not create or update a receiver binding.
const deviceCount = new URLSearchParams(window.location.search).get('list') === 'long' ? 20 : 3;
const t = (key: string) => key;
const noop = () => {};
type ViewRef = React.ComponentRef<typeof View>;

function DeviceRailMotionFixture() {
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [workHeight, setWorkHeight] = useState(0);
  const [gesturePresses, setGesturePresses] = useState(0);
  const [managementPresses, setManagementPresses] = useState(0);
  const [selectionPresses, setSelectionPresses] = useState(0);
  const [selected, setSelected] = useState('local');
  const settings = useRef<ViewRef>(null);
  const more = useRef<ViewRef>(null);
  const toggle = useRef<ViewRef>(null);
  const manage = useRef<ViewRef>(null);
  const devices = Array.from({ length: deviceCount }, (_, index) => {
    const id = 'fixture-' + (index + 1);
    return { id, name: 'Fixture computer ' + (index + 1), selected: selected === id, onPress: () => {
      setSelectionPresses(value => value + 1);
      setSelected(id);
    } };
  });

  return <View style={styles.root}>
    <DraftToolbar t={t} language="zh-CN" full={full} editing={false} busy={busy} menuOpen={false}
      devicesExpanded={expanded} canToggleDevices canEdit={false} canCopy={false} settingsOpen={false}
      devicesButtonRef={toggle} settingsButtonRef={settings} moreButtonRef={more} onSettings={noop}
      onEdit={noop} onCopy={noop} onMore={noop} onFull={() => setFull(value => !value)}
      onToggleDevices={() => setExpanded(value => !value)} />
    <View testID="fixture-work" style={styles.work} onLayout={event => setWorkHeight(event.nativeEvent.layout.height)}>
      <Pressable testID="fixture-gesture" accessibilityRole="button" accessibilityLabel="Fixture recording gesture"
        style={StyleSheet.absoluteFill} onPress={() => {
          setGesturePresses(value => value + 1);
          setBusy(value => !value);
        }} />
      {!full && <View testID="fixture-draft" pointerEvents="none" style={styles.draft}><Text>Fixture draft</Text></View>}
      {!full && <View testID="fixture-split" pointerEvents="none" style={styles.split} />}
      <View testID="fixture-preview" pointerEvents="none" style={styles.preview}><Text>Fixture transcript</Text></View>
      <Text testID="fixture-events" pointerEvents="none" style={styles.events}>
        {JSON.stringify({ gesturePresses, managementPresses, selectionPresses, selected })}
      </Text>
      <DeviceRail t={t} language="zh-CN" expanded={expanded} full={full} busy={busy} workHeight={workHeight}
        devices={devices} localSelected={selected === 'local'} onLocal={() => {
          setSelectionPresses(value => value + 1);
          setSelected('local');
        }} buttonRef={manage} onDevices={() => setManagementPresses(value => value + 1)} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f5f7f6' },
  work: { flex: 1 },
  draft: { height: '40%', padding: 10, backgroundColor: '#ffffff' },
  split: { height: 10, backgroundColor: '#dde7e2' },
  preview: { height: 50, padding: 10 },
  events: { position: 'absolute', left: 8, bottom: 8, fontSize: 12 },
});

registerRootComponent(DeviceRailMotionFixture);
