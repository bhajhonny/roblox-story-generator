import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {RobloxStory} from './RobloxStory';
import sceneData from '../public/scene.json';

const Root: React.FC = () => {
  return React.createElement(Composition, {
    id: 'RobloxStory',
    component: RobloxStory,
    durationInFrames: sceneData.durationInFrames || 600,
    fps: 30,
    width: 1080,
    height: 1920,
  });
};

registerRoot(Root);
