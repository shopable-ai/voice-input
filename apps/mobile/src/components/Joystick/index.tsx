import React, { useState, useRef } from 'react';
import { View, PanResponder, StyleSheet } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Direction, JoystickGesture } from '../../types/direction';
import {
  getDirectionFromAngle,
  calculateDistance,
  calculateAngle,
  radiansToDegrees,
} from '../../utils/direction';
import { APP_CONFIG } from '../../config';

interface JoystickProps {
  size?: number;
  onStart?: () => void;
  onMove?: (gesture: JoystickGesture) => void;
  onEnd?: (gesture: JoystickGesture) => void;
  disabled?: boolean;
}

export const Joystick: React.FC<JoystickProps> = ({
  size = 300,
  onStart,
  onMove,
  onEnd,
  disabled = false,
}) => {
  const [handlePosition, setHandlePosition] = useState({ x: 0, y: 0 });
  const [isActive, setIsActive] = useState(false);
  const currentGesture = useRef<JoystickGesture>({
    direction: null,
    distance: 0,
    angle: 0,
  });

  const center = size / 2;
  const maxRadius = size / 2 - 50;
  const handleRadius = 40;

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => !disabled,
    onStartShouldSetPanResponderCapture: () => !disabled,
    onMoveShouldSetPanResponder: () => !disabled,
    onMoveShouldSetPanResponderCapture: () => !disabled,
    onPanResponderTerminationRequest: () => false,

    onPanResponderGrant: () => {
      setIsActive(true);
      setHandlePosition({ x: 0, y: 0 });
      currentGesture.current = {
        direction: null,
        distance: 0,
        angle: 0,
      };

      if (onStart) {
        onStart();
      }
    },

    onPanResponderMove: (evt, gestureState) => {
      const dx = gestureState.dx;
      const dy = gestureState.dy;

      // 计算距离
      const distance = calculateDistance(0, 0, dx, dy);
      const limitedDistance = Math.min(distance, maxRadius);

      // 计算角度（弧度）
      const angleRad = calculateAngle(0, 0, dx, dy);
      const angleDeg = radiansToDegrees(angleRad);

      // 限制手柄位置在圆形范围内
      const ratio = limitedDistance / distance;
      const limitedX = dx * ratio;
      const limitedY = dy * ratio;

      setHandlePosition({ x: limitedX, y: limitedY });

      // 计算方向
      const direction = getDirectionFromAngle(angleDeg);

      currentGesture.current = {
        direction,
        distance: limitedDistance,
        angle: angleDeg,
      };

      if (onMove && distance > APP_CONFIG.joystick.threshold) {
        onMove(currentGesture.current);
      }
    },

    onPanResponderRelease: () => {
      setIsActive(false);
      setHandlePosition({ x: 0, y: 0 });

      if (onEnd) {
        onEnd(currentGesture.current);
      }

      currentGesture.current = {
        direction: null,
        distance: 0,
        angle: 0,
      };
    },
  });

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <View {...panResponder.panHandlers} style={styles.touchArea}>
        <Svg width={size} height={size}>
          {/* 外圆 */}
          <Circle
            cx={center}
            cy={center}
            r={maxRadius}
            stroke={isActive ? '#4FC3F7' : '#64B5F6'}
            strokeWidth={4}
            fill="rgba(79, 195, 247, 0.1)"
          />

          {/* 中心点 */}
          <Circle cx={center} cy={center} r={8} fill="#4FC3F7" opacity={0.5} />

          {/* 方向线（如果激活） */}
          {isActive && handlePosition.x !== 0 && handlePosition.y !== 0 && (
            <Line
              x1={center}
              y1={center}
              x2={center + handlePosition.x}
              y2={center + handlePosition.y}
              stroke="#4FC3F7"
              strokeWidth={2}
              opacity={0.6}
            />
          )}

          {/* 摇杆手柄 */}
          <Circle
            cx={center + handlePosition.x}
            cy={center + handlePosition.y}
            r={handleRadius}
            fill={isActive ? '#4FC3F7' : '#90CAF9'}
            opacity={isActive ? 1 : 0.8}
          />

          {/* 手柄中心点 */}
          <Circle
            cx={center + handlePosition.x}
            cy={center + handlePosition.y}
            r={handleRadius / 2}
            fill="white"
            opacity={0.6}
          />
        </Svg>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  touchArea: {
    width: '100%',
    height: '100%',
  },
});
