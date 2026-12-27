import React from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';

/**
 * Renders one of the shared SVG illustrations on every platform.
 * react-native-svg's web build has no SvgXml, so the browser draws the SVG markup directly.
 */
export const IllustrationView: React.FC<{ svg: string; size: number; style?: StyleProp<ViewStyle> }> = ({ svg, size, style }) => {
  if (Platform.OS === 'web') {
    const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
    return (
      <View style={[{ width: size, height: size }, style]} pointerEvents="none">
        {React.createElement('div', { style: { width: size, height: size, display: 'flex' }, dangerouslySetInnerHTML: { __html: sized } })}
      </View>
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { SvgXml } = require('react-native-svg');
  return <SvgXml xml={svg} width={size} height={size} style={style} pointerEvents="none" />;
};
