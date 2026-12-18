import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {RobloxStory} from './RobloxStory';
import sceneJson from '../public/scene.json';

// Cast through unknown: the composition settings come from the generated
// scene data, not from the JSON file's inferred literal type.
const sceneData = sceneJson as unknown as {
  fps?: number;
  durationInFrames?: number;
};

const Root: React.FC = () => {
  return React.createElement(Composition, {
    id: 'RobloxStory',
    component: RobloxStory,
    durationInFrames: sceneData.durationInFrames || 24 * 80,
    fps: sceneData.fps || 24,
    width: 1080,
    height: 1920,
  });
};

registerRoot(Root);
