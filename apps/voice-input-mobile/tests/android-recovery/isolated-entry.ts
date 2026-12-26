import {LogBox} from 'react-native';
import '../../index';

// The embedded debug bundle has no DevTools host. Keep its diagnostic overlay
// from obscuring touch targets while retaining logcat and crash reporting.
LogBox.ignoreAllLogs();
