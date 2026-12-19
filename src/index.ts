import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {RobloxStory} from './RobloxStory';
import {IndianMythologyComposition} from './IndianMythology';
import sceneJson from '../public/scene.json';

const sceneData = sceneJson as unknown as {fps?: number; durationInFrames?: number};

const Root: React.FC = () => React.createElement(
  React.Fragment,
  null,
  React.createElement(Composition, {
    id: 'RobloxStory',
    component: RobloxStory,
    durationInFrames: sceneData.durationInFrames || 24 * 80,
    fps: sceneData.fps || 24,
    width: 1080,
    height: 1920,
  }),
  React.createElement(IndianMythologyComposition),
);

registerRoot(Root);
