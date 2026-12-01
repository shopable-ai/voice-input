# Reconstructed from the Python 3.7 bytecode in aiPhone.exe.
import os, sys, time
from pynput.keyboard import Key, Controller
import re, json, time, pyperclip
textArray = []
keyboard = Controller()


class TextHelper:

    @staticmethod
    def AddText(text):
        if text:
            pyperclip.copy(text)
            keyboard.press(Key.ctrl)
            keyboard.type("v")
            keyboard.release(Key.ctrl)
            textArray.append(text)

    @staticmethod
    def delTextArray():
        temp = textArray.pop()
        if temp:
            delStr = temp
        else:
            delStr = "1"
        if delStr:
            for i in range(delStr.length):
                keyboard.press(Key.delete)
                keyboard.release(Key.delete)

    @staticmethod
    def doEnter():
        keyboard.press(Key.enter)
        keyboard.release(Key.enter)

    @staticmethod
    def delLastAword():
        findLetter = None
        lastLen = None
        select = ""
        count = 0
        doBack = 1
        while findLetter == None and count < 100:
            keyboard.press(Key.shift)
            keyboard.press(Key.left)
            keyboard.release(Key.left)
            keyboard.release(Key.shift)
            keyboard.press(Key.ctrl)
            keyboard.type("c")
            keyboard.release(Key.ctrl)
            time.sleep(0.02)
            select = pyperclip.paste()
            if select:
                findLetter = re.search("，|。|？|！|\n|\r", select[:-1])
                if findLetter != None:
                    if re.search("，|。|？|！", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[1:len(select)]
                    if re.search("\r\n", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[4:len(select)]
                    if re.search("\r|\n", select[:-1]):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        select = select[2:len(select)]
                    print("will right:", len(select), len(select.lstrip()), len(select) - len(select.lstrip()) - 1)
                    for i in range(len(select) - len(select.lstrip()) - 1):
                        keyboard.press(Key.shift)
                        keyboard.press(Key.right)
                        keyboard.release(Key.right)
                        keyboard.release(Key.shift)
                        print("press right,for i:", i)

                elif findLetter == None and lastLen == len(select):
                    findLetter = 1
                print("select", findLetter != None, count, select, "lastLen", lastLen, "len(select)", len(select), select.lstrip(), len(select.lstrip()))
                lastLen = len(select)
            count = count + 1

        if findLetter != None:
            keyboard.press(Key.backspace)
            keyboard.release(Key.backspace)

    @staticmethod
    def delStrByLen(count):
        if count == None or count == 0:
            return
        for i in range(count):
            keyboard.press(Key.backspace)
            keyboard.release(Key.backspace)

    @staticmethod
    def delStrByAll():
        findLetter = None
        count = 0
        keyboard.press(Key.shift)
        for i in range(100):
            keyboard.press(Key.left)
            keyboard.release(Key.left)

        keyboard.release(Key.shift)
        keyboard.press(Key.ctrl)
        keyboard.type("c")
        keyboard.release(Key.ctrl)
        select = pyperclip.paste()
        keyboard.press(Key.shift)
        for i in range(100):
            keyboard.press(Key.right)
            keyboard.release(Key.right)

        keyboard.release(Key.shift)
        findLetter = re.search("，|。", select[:-1])
        if findLetter:
            index1 = select[:-1].rfind("，")
            index2 = select[:-1].rfind("。")
            index = max(index1, index2)
            keyboard.press(Key.shift)
            for i in range(100 - index + 1):
                keyboard.press(Key.left)
                keyboard.release(Key.left)

            keyboard.release(Key.shift)
            keyboard.press(Key.delete)
            keyboard.release(Key.delete)
