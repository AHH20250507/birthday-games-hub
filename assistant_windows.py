"""User-driven Windows helper. No installation or persistent change on opening the menu."""
from pathlib import Path
import subprocess
import sys

import worker


def startup():
    import win32com.client
    shell = win32com.client.Dispatch('WScript.Shell')
    path = Path(shell.SpecialFolders('Startup')) / 'BirthdayGamesHub-v2.lnk'
    exe = Path(sys.executable).with_name('pythonw.exe')
    source = Path(__file__).with_name('worker.py').resolve()
    if path.exists():
        link = shell.CreateShortcut(str(path))
        if link.Arguments != f'"{source}"' or Path(link.TargetPath) != exe:
            print('发现不同来源的同名开机项，未更改。')
            return
        if input('停用当前用户的生日会开机助手？输入 Y 确认：').strip().upper() == 'Y':
            path.unlink()
            print('已停用。已经运行的助手会在退出 Windows 时结束。')
        return
    if not worker.key_for_worker() or not exe.exists():
        print('请先配置密钥并确认已安装 Windows 版 Python。')
        return
    worker.verify_repo()
    print('启用后，每次登录 Windows 会在后台检查私有库，自动向原 AI 接口提交排队视频的画面，可能消耗 AI 额度。')
    if input('输入 Y 确认启用，其他输入取消：').strip().upper() != 'Y':
        return
    link = shell.CreateShortcut(str(path))
    link.TargetPath = str(exe)
    link.Arguments = f'"{source}"'
    link.WorkingDirectory = str(source.parent)
    link.Description = '生日会工作台 · 私有视频任务助手'
    link.Save()
    print('已启用，下次登录生效。再次选择此项可停用。请保持助手文件夹路径不变。')


def menu():
    print('绿怡生日会工作台 · 电脑助手')
    while True:
        print('\n1  设置或更换 AI 密钥（仅存 Windows 凭据管理器）')
        print('2  检查私有库和本机环境（不调用 AI）')
        print('3  测试一条公开视频（调用 AI，不入库）')
        print('4  现在开始处理排队任务（关闭窗口即停止）')
        print('5  开启或关闭登录 Windows 后自动运行')
        print('6  连接正式工作台（使用本机 GitHub 登录，不需填写令牌）')
        print('0  退出')
        choice = input('请选择：').strip()
        try:
            if choice == '0':
                return
            if choice == '1':
                worker.setup()
            elif choice == '2':
                subprocess.run([sys.executable, '-X', 'utf8', worker.__file__, '--check'])
            elif choice == '3':
                print('只发送临时截图给 ai666.live，可能消耗 AI 额度；不写入 GitHub。')
                link = input('粘贴单条抖音网址，留空取消：').strip()
                if link:
                    worker.check_video(link)
            elif choice == '4':
                worker.main()
            elif choice == '5':
                startup()
            elif choice == '6':
                folder = Path(__file__).resolve().parent
                subprocess.run([sys.executable, '-X', 'utf8', str(folder / 'desktop_link.py'), '--open',
                                '--reviewed', str(folder.parent / 'one-cover.local.json')])
        except worker.Unavailable as exc:
            print(str(exc))
        except Exception:
            print('本次操作未完成，请检查网络、凭据和本机依赖。')


if __name__ == '__main__':
    try:
        menu()
    except (KeyboardInterrupt, EOFError):
        pass
