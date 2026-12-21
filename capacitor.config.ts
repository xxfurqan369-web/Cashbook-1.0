const config = {
  appId: 'com.cashbook.pk',
  appName: 'Cashbook',
  webDir: 'dist',
  backgroundColor: '#040A18',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#040A18',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      backgroundColor: '#040A18',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#071429',
    },
  },
};

export default config;
