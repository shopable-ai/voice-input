import React from 'react';
import { StatusBar } from 'react-native';
import { HomeScreen } from './screens/HomeScreen';

const App: React.FC = () => {
  return (
    <>
      <StatusBar barStyle="light-content" backgroundColor="#121212" />
      <HomeScreen />
    </>
  );
};

export default App;
