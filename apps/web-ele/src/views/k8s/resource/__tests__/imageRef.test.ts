import { describe, expect, it } from 'vitest';

import { splitImage } from '../imageRef';

describe('splitImage（#105）', () => {
  it('普通镜像拆出 repo 与 tag', () => {
    expect(splitImage('nginx:1.25')).toEqual({
      digest: '',
      repo: 'nginx',
      tag: '1.25',
    });
  });

  it('带点的主机 + 端口 + tag', () => {
    expect(splitImage('registry.example.com:5000/app:v2')).toEqual({
      digest: '',
      repo: 'registry.example.com:5000/app',
      tag: 'v2',
    });
  });

  it('单段主机 + 端口、无 tag：端口不被当成 tag', () => {
    expect(splitImage('localhost:5000/app')).toEqual({
      digest: '',
      repo: 'localhost:5000/app',
      tag: '',
    });
  });

  it('digest 镜像：digest 单独拆出，不当作 tag', () => {
    expect(splitImage('nginx@sha256:abcdef0123456789')).toEqual({
      digest: 'sha256:abcdef0123456789',
      repo: 'nginx',
      tag: '',
    });
  });

  it('无 tag 镜像原样作为 repo', () => {
    expect(splitImage('busybox')).toEqual({
      digest: '',
      repo: 'busybox',
      tag: '',
    });
  });
});
