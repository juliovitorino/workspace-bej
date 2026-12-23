"""Synthetic motion and visibility checks using the same OpenCV worker."""
import importlib.util
import pathlib
import unittest
import cv2 as cv
import numpy as np

spec = importlib.util.spec_from_file_location("tracking", pathlib.Path(__file__).with_name("bej-track-object.py"))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
cv.setNumThreads(2)


class Video:
    def __init__(self, mode):
        self.mode = mode
        self.i = 0
        self.target = np.random.default_rng(342).integers(30,200,(60,80,3),dtype=np.uint8)

    def isOpened(self):
        return True

    def get(self, prop):
        return {cv.CAP_PROP_FRAME_WIDTH:640,cv.CAP_PROP_FRAME_HEIGHT:360,cv.CAP_PROP_POS_FRAMES:self.i}[prop]

    def set(self, prop, i):
        self.i = i
        return True

    def read(self):
        frame = np.full((360,640,3),110,dtype=np.uint8)
        i = self.i
        self.i += 1
        x = 80+2*i
        patch = self.target.copy()
        if i>=8:
            if self.mode=="jump":
                x += 280
            if self.mode=="light":
                patch = cv.convertScaleAbs(patch,alpha=.8,beta=50)
            if self.mode=="occlusion":
                patch[:,:72] = 110
        frame[90:150,x:x+80] = patch
        return True,frame


class Safety(unittest.TestCase):
    def test_camera_and_light(self):
        for algorithm in ("CSRT","KCF"):
            for mode in ("jump","light","occlusion"):
                with self.subTest(algorithm=algorithm,mode=mode):
                    plan = dict(first=0,times=[i/20 for i in range(16)],reverse=False,progress=False,
                                horizontal=True,algorithm=algorithm,region=dict(x=12.5,y=25,w=12.5,h=60/3.6))
                    out = worker.run(plan,Video(mode))
                    if mode=="light":
                        self.assertEqual(out["trackedFrames"],16)
                    else:
                        self.assertEqual(out["lostAt"],.4)


if __name__=="__main__":
    unittest.main()
